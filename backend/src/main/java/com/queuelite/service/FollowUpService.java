package com.queuelite.service;

import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.FollowUp;
import com.queuelite.model.Token;
import com.queuelite.repository.TokenRepository;
import com.queuelite.util.IstTime;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * The doctor's "come back in X days". Stored on the visit it was given at,
 * so it reads from and writes to the same rows as the queue.
 */
@Service
public class FollowUpService {

    private static final Logger log = LoggerFactory.getLogger(FollowUpService.class);

    // Overdue follow-ups plus the next few weeks. Overdue ones never expire:
    // a patient who did not come back is exactly who the list is for.
    static final int LIST_WITHIN_DAYS = 30;

    private final QueueService queue;
    private final TokenRepository tokens;

    private final StaffAudit audit;
    private final TransactionTemplate transactions;

    public FollowUpService(QueueService queue, TokenRepository tokens, StaffAudit audit, TransactionTemplate transactions) {
        this.audit = audit;
        this.transactions = transactions;
        this.queue = queue;
        this.tokens = tokens;
    }

    /** Records a follow-up against one of today's visits. */
    public FollowUp schedule(Clinic clinic, UUID tokenId, long days, String note) {
        ClinicService.requireQueueUpdates(clinic);
        Token token = queue.todayTokens(clinic.id(), false).stream()
                .filter(candidate -> candidate.id().equals(tokenId))
                .findFirst()
                .orElseThrow(() -> ApiException.notFound("Token not found"));

        Token updated = transactions.execute(tx -> {
            Token result = tokens.setFollowUp(clinic.id(), token.id(), IstTime.addDays(days, queue.now()),
                    note.isEmpty() ? null : note).orElseThrow(() -> new ApiException(
                            org.springframework.http.HttpStatus.CONFLICT, "Visit changed. Refresh before scheduling."));
            audit.record(clinic, "follow_up", result);
            return result;
        });

        queue.invalidate(clinic.id());
        log.info("follow-up scheduled tokenNumber={} days={}", token.tokenNumber(), days);
        return FollowUp.of(updated);
    }

    public List<FollowUp> listOpen(Clinic clinic) {
        audit.record(clinic, "follow_ups_view", null);
        return tokens
                .openFollowUps(clinic.id(), IstTime.addDays(LIST_WITHIN_DAYS, queue.now()))
                .stream()
                .map(FollowUp::of)
                .map(followUp -> followUp.withDaysUntil(IstTime.daysUntil(followUp.dueOn(), queue.now())))
                .toList();
    }

    public FollowUp setStatus(Clinic clinic, UUID followUpId, String status, String logMessage) {
        ClinicService.requireQueueUpdates(clinic);
        Token token = transactions.execute(tx -> {
            Token result = tokens.setFollowUpStatus(clinic.id(), followUpId, status)
                    .orElseThrow(() -> ApiException.notFound("Follow-up not found"));
            audit.record(clinic, "follow_up_" + status, result);
            return result;
        });

        // The follow-up list reads from the same rows as the queue.
        queue.invalidate(clinic.id());
        log.info(logMessage);
        return FollowUp.of(token);
    }
}
