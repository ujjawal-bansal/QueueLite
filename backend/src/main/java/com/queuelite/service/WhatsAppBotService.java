package com.queuelite.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.queuelite.config.AppConfig;
import com.queuelite.model.Clinic;
import com.queuelite.model.QueueState;
import com.queuelite.model.Token;
import com.queuelite.service.notification.Notifier;
import com.queuelite.util.IstTime;
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * The WhatsApp "where am I in the queue?" bot: checks Meta's signature, reads
 * incoming messages and composes the reply each patient gets.
 */
@Service
public class WhatsAppBotService {

    private static final Logger log = LoggerFactory.getLogger(WhatsAppBotService.class);

    private final AppConfig config;
    private final ClinicService clinics;
    private final QueueService queue;
    private final Notifier notifier;
    private final ObjectMapper json;

    public WhatsAppBotService(AppConfig config, ClinicService clinics, QueueService queue, Notifier notifier,
                              ObjectMapper json) {
        this.config = config;
        this.clinics = clinics;
        this.queue = queue;
        this.notifier = notifier;
        this.json = json;
    }

    public static boolean hasValidSignature(String header, byte[] body, String appSecret) {
        if (header == null || body == null || appSecret == null || appSecret.isEmpty()) {
            return false;
        }

        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(appSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String expected = "sha256=" + HexFormat.of().formatHex(mac.doFinal(body));
            return MessageDigest.isEqual(header.getBytes(StandardCharsets.UTF_8),
                    expected.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException | InvalidKeyException error) {
            return false;
        }
    }

    /** Answers every text message in a webhook delivery with the sender's place in the queue. */
    public void handle(byte[] rawBody) {
        try {
            JsonNode payload = json.readTree(rawBody);
            List<JsonNode> messages = new ArrayList<>();
            payload.path("entry").forEach(entry ->
                    entry.path("changes").forEach(change ->
                            change.path("value").path("messages").forEach(messages::add)));

            if (messages.isEmpty()) {
                return;
            }

            Optional<Clinic> clinic = clinics.find(config.clinicSlug());
            if (clinic.isEmpty()) {
                log.error("whatsapp bot: clinic not found slug={}", config.clinicSlug());
                return;
            }

            for (JsonNode message : messages) {
                String from = message.path("from").asText("");

                if (!"text".equals(message.path("type").asText())) {
                    notifier.replyToPatient(from, "Send any message to check your place in the queue.");
                    continue;
                }

                log.info("whatsapp message received type=text");
                notifier.replyToPatient(from, statusReply(clinic.get(), from));
            }
        } catch (Exception error) {
            log.error("whatsapp webhook handling failed: {}", error.getClass().getSimpleName());
        }
    }

    public String statusReply(Clinic clinic, String phone) {
        Optional<Token> found = queue.findActiveByPhone(clinic.id(), phone);
        boolean hasPhone = clinic.phone() != null && !clinic.phone().isEmpty();

        if (found.isEmpty()) {
            return "We could not find an active token for this number at " + clinic.name() + " today. "
                    + "Please check with the front desk" + (hasPhone ? " or call " + clinic.phone() : "") + ".";
        }

        Token token = found.get();
        QueueState state = queue.state(clinic, false);
        String link = notifier.trackingUrl(clinic.slug(), token.id());

        if (Token.IN_PROGRESS.equals(token.status())) {
            return "It's your turn now - token #" + token.tokenNumber() + ". Please go in.";
        }

        int ahead = QueueRules.countPatientsAhead(state.tokens(), token);
        String nowServing = state.currentTokenNumber() != null
                ? "Now serving #" + state.currentTokenNumber() + "."
                : "The queue has not started yet.";

        if (clinic.paused(queue.now())) return "Consultations paused. Check again after "
                + IstTime.formatClock(clinic.pausedUntil()) + ". Track: " + link;
        if (ahead == 0) {
            return "You're next - token #" + token.tokenNumber() + ". " + nowServing + " Track: " + link;
        }

        String aheadLabel = ahead + " " + (ahead == 1 ? "patient" : "patients") + " ahead of you";
        WaitWindow window = WaitWindow.forecast(clinic, state, token, queue.now());
        if (window == null) return "Please contact reception for an update.";
        Instant readyAt = window.estimate();

        // Past closing the arithmetic still produces a time, but one the clinic
        // will not be open at. Say so plainly instead of quoting it.
        if (QueueRules.isAfterClosing(readyAt, clinic, queue.now())) {
            return "Your token is #" + token.tokenNumber() + ". " + nowServing + " " + aheadLabel + ", "
                    + "which may run past closing today. Please call the "
                    + "front desk" + (hasPhone ? " on " + clinic.phone() : "") + " to check. Track: " + link;
        }

        // A clock time is what someone forty back can actually act on.
        return "Your token is #" + token.tokenNumber() + ". " + nowServing + " "
                + aheadLabel + " - around " + IstTime.formatClock(readyAt) + ". "
                + "Times can change. Track: " + link;
    }
}
