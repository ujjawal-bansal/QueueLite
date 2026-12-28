package com.queuelite.service;

import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.QueueState;
import com.queuelite.model.Token;
import com.queuelite.repository.TokenRepository;
import com.queuelite.service.notification.Notifier;
import java.util.UUID;
import org.springframework.stereotype.Service;

/**
 * Everything the front desk does to a token: issuing it, calling it in,
 * pushing it back and closing it out. Each change drops the shared queue
 * snapshot and lets the reminder engine re-check who is now due a message.
 */
@Service
public class TokenService {

    private final QueueWriter writer;

    private final QueueService queue;
    private final TokenRepository tokens;
    private final Notifier notifier;
    private final ReminderService reminders;

    public TokenService(QueueService queue, TokenRepository tokens, Notifier notifier, ReminderService reminders,
                        QueueWriter writer) {
        this.writer = writer;
        this.queue = queue;
        this.tokens = tokens;
        this.notifier = notifier;
        this.reminders = reminders;
    }

    /** A freshly issued token, and whether the patient was sent its link. */
    public record IssuedToken(Token token, boolean notified, boolean replay) {}

    /**
     * Finds a token for its tracking page. Already in the snapshot the whole
     * waiting room shares, so reading it from there costs nothing. Only a link
     * to another day's token needs its own lookup.
     */
    public Token findForTracking(Clinic clinic, QueueState state, UUID tokenId) {
        return state.tokens().stream()
                .filter(candidate -> candidate.id().equals(tokenId))
                .findFirst()
                .or(() -> tokens.findById(clinic.id(), tokenId))
                .orElseThrow(() -> ApiException.notFound("Token not found"));
    }

    public IssuedToken issue(Clinic clinic, QueueWriter.Registration request) {
        var receipt = writer.register(clinic, request);
        Token token = receipt.token();
        if (receipt.replay()) return new IssuedToken(token, false, true);
        queue.invalidate(clinic.id());
        boolean sent = token.notifyAllowed() && notifier.notifyTokenIssued(token.patientPhone(),
                clinic.name(), token.tokenNumber(), clinic.slug(), token.id());
        if (!token.remote()) reminders.runInBackground(clinic);
        return new IssuedToken(token, sent, false);
    }

    public Token call(Clinic clinic, UUID explicit, QueueWriter.Expected expected) {
        return committed(clinic, writer.call(clinic, explicit, expected));
    }

    public Token change(Clinic clinic, UUID tokenId, Integer revision, String action, int places) {
        return committed(clinic, writer.change(clinic, tokenId, revision, action, places));
    }

    private Token committed(Clinic clinic, Token token) {
        queue.invalidate(clinic.id());
        reminders.runInBackground(clinic);
        return token;
    }
}
