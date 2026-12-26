package com.queuelite.service;

import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.QueueState;
import com.queuelite.model.Token;
import com.queuelite.repository.TokenRepository;
import com.queuelite.service.notification.Notifier;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/**
 * Everything the front desk does to a token: issuing it, calling it in,
 * pushing it back and closing it out. Each change drops the shared queue
 * snapshot and lets the reminder engine re-check who is now due a message.
 */
@Service
public class TokenService {

    private static final Logger log = LoggerFactory.getLogger(TokenService.class);

    private final QueueService queue;
    private final TokenRepository tokens;
    private final Notifier notifier;
    private final ReminderService reminders;

    public TokenService(QueueService queue, TokenRepository tokens, Notifier notifier, ReminderService reminders) {
        this.queue = queue;
        this.tokens = tokens;
        this.notifier = notifier;
        this.reminders = reminders;
    }

    /** A freshly issued token, and whether the patient was sent its link. */
    public record IssuedToken(Token token, boolean notified, QueueState state) {}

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

    public IssuedToken issue(Clinic clinic, String name, String phone) {
        // Issued here rather than by a stored function. Correctness under two
        // entries landing together comes from the unique index on (clinic,
        // day, number): a collision means somebody else took the number in
        // between, so read again and take the next one. Five attempts covers
        // any realistic collision at one front desk.
        Token token = null;
        List<Token> today = new ArrayList<>();
        for (int attempt = 0; token == null; attempt++) {
            try {
                var day = queue.today();
                today = new ArrayList<>(queue.todayTokens(clinic.id(), true));
                if (!day.equals(queue.today())) {
                    continue; // The read crossed midnight in the clinic.
                }
                token = tokens.insert(clinic.id(), QueueService.nextTokenNumber(today), name, phone,
                        day, queue.now());
            } catch (DuplicateKeyException collision) {
                if (attempt >= 4) {
                    throw ApiException.badRequest("Could not allocate a token number. Please try again.");
                }
                log.warn("token number collided, taking the next attempt={}", attempt + 1);
            }
        }

        queue.invalidate(clinic.id());
        log.info("token issued tokenNumber={}", token.tokenNumber());

        boolean notified = notifier.notifyTokenIssued(phone, clinic.name(), token.tokenNumber(), clinic.slug(), token.id());

        // Someone joining an empty or nearly empty queue is immediately due
        // their reminder.
        reminders.runInBackground(clinic);
        // Only the response uses this local snapshot. Reminders still read fresh.
        today.add(token);
        return new IssuedToken(token, notified, queue.describe(clinic, List.copyOf(today)));
    }

    public Token callIn(Clinic clinic, UUID tokenId) {
        if (tokens.findById(clinic.id(), tokenId).isEmpty()) {
            throw ApiException.notFound("Token not found");
        }
        Token token = callInById(clinic, tokenId);

        // Everyone behind just moved up one, which is what decides who is now
        // due a reminder.
        reminders.runInBackground(clinic);
        return token;
    }

    /**
     * Calls in whoever is at the front. With a hundred tokens on the screen,
     * hunting for the right row is the slowest thing the desk does.
     */
    public Token callNext(Clinic clinic) {
        Token front = queue.nextWaiting(clinic.id())
                .orElseThrow(() -> new ApiException(HttpStatus.CONFLICT, "Nobody is waiting"));
        Token token = callInById(clinic, front.id());

        reminders.runInBackground(clinic);
        return token;
    }

    /**
     * Puts a patient back in the queue, a chosen number of patients later.
     * Works from any status: "see this person after three more patients" makes
     * sense whether they are waiting, mid-call, or were written off earlier.
     */
    public Token pushBack(Clinic clinic, UUID tokenId, int places) {
        QueueState state = queue.state(clinic, true);
        Token token = state.tokens().stream()
                .filter(candidate -> candidate.id().equals(tokenId))
                .findFirst()
                .orElseThrow(() -> ApiException.notFound("Token not found"));

        Token updated = tokens.pushBack(clinic.id(), tokenId,
                        QueueRules.positionAfter(state.tokens(), token, places))
                .orElseThrow(() -> ApiException.notFound("Token not found"));

        queue.invalidate(clinic.id());
        log.info("token pushed back in the queue tokenNumber={} places={}", updated.tokenNumber(), places);

        reminders.runInBackground(clinic);
        return updated;
    }

    public Token setStatus(Clinic clinic, UUID tokenId, String status, String logMessage) {
        Token token = tokens.setStatus(clinic.id(), tokenId, status, queue.now())
                .orElseThrow(() -> ApiException.notFound("Token not found"));

        queue.invalidate(clinic.id());
        log.info("{} tokenNumber={}", logMessage, token.tokenNumber());

        // Finishing a visit or dropping a no-show pulls everyone behind forward.
        reminders.runInBackground(clinic);
        return token;
    }

    /** Moves a token to in_progress, closing out whoever was being seen. */
    private Token callInById(Clinic clinic, UUID tokenId) {
        // Explicit IDs were checked in callIn. Call Next already selected
        // the token from this clinic's fresh queue.

        Token token = tokens.callIn(clinic.id(), tokenId, queue.today(), queue.now())
                .filter(found -> Objects.nonNull(found.id()))
                .orElseThrow(() -> ApiException.notFound("Token not found"));

        queue.invalidate(clinic.id());
        log.info("token called in tokenNumber={}", token.tokenNumber());
        return token;
    }
}
