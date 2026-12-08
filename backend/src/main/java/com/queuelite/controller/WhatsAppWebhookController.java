package com.queuelite.controller;

import com.queuelite.config.AppConfig;
import com.queuelite.config.BackgroundTasks;
import com.queuelite.service.WhatsAppBotService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Patients message the clinic's WhatsApp number to ask where they stand. The
 * reply lands inside the 24h service window they just opened, so it can be
 * free-form text rather than an approved template.
 */
@RestController
@RequestMapping("/api/whatsapp")
public class WhatsAppWebhookController {

    private static final Logger log = LoggerFactory.getLogger(WhatsAppWebhookController.class);

    private final AppConfig config;
    private final WhatsAppBotService bot;
    private final BackgroundTasks background;

    public WhatsAppWebhookController(AppConfig config, WhatsAppBotService bot, BackgroundTasks background) {
        this.config = config;
        this.bot = bot;
        this.background = background;
    }

    /** Meta's one-time subscription handshake. */
    @GetMapping("/webhook")
    public ResponseEntity<String> verify(@RequestParam(name = "hub.mode", required = false) String mode,
                                         @RequestParam(name = "hub.verify_token", required = false) String token,
                                         @RequestParam(name = "hub.challenge", required = false) String challenge) {
        if ("subscribe".equals(mode) && token != null && token.equals(config.whatsapp().verifyToken())) {
            log.info("whatsapp webhook verified");
            return ResponseEntity.ok().contentType(MediaType.TEXT_PLAIN).body(challenge == null ? "" : challenge);
        }

        log.warn("whatsapp webhook verification rejected");
        return ResponseEntity.status(403).contentType(MediaType.TEXT_PLAIN).body("Forbidden");
    }

    @PostMapping("/webhook")
    public ResponseEntity<String> receive(@RequestHeader(name = "X-Hub-Signature-256", required = false) String signature,
                                          @RequestBody(required = false) byte[] rawBody) {
        // Without this check anyone who learns the URL could feed us fake
        // patient messages. Meta signs the exact bytes it sent.
        if (!WhatsAppBotService.hasValidSignature(signature, rawBody, config.whatsapp().appSecret())) {
            log.warn("whatsapp webhook signature mismatch");
            return ResponseEntity.status(403).contentType(MediaType.TEXT_PLAIN).body("Forbidden");
        }

        // Acknowledge immediately - Meta retries anything slower than a few seconds.
        background.execute(() -> bot.handle(rawBody));
        return ResponseEntity.ok().contentType(MediaType.TEXT_PLAIN).body("OK");
    }
}
