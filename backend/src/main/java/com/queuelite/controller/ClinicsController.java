package com.queuelite.controller;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.queuelite.config.AppConfig;
import com.queuelite.dto.ApiResponse;
import com.queuelite.exception.ApiException;
import com.queuelite.model.Clinic;
import com.queuelite.model.QueueState;
import com.queuelite.model.Token;
import com.queuelite.security.RateLimited;
import com.queuelite.security.RateLimiter.Budget;
import com.queuelite.security.StaffOnly;
import com.queuelite.service.ClinicService;
import com.queuelite.service.WaitWindow;
import com.queuelite.service.QueueWriter;
import com.queuelite.service.ReminderService;
import com.queuelite.service.QueueService;
import com.queuelite.service.TokenService;
import com.queuelite.service.notification.Notifier;
import com.queuelite.util.Requests;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class ClinicsController {

    private static final Pattern TEN_DIGITS = Pattern.compile("^\\d{10}$");
    private static final TypeReference<Map<String, Object>> MAP = new TypeReference<>() {};

    private final AppConfig config;
    private final QueueService queue;
    private final TokenService tokens;
    private final ClinicService clinics;
    private final Notifier notifier;
    private final ObjectMapper json;
    private final QueueWriter writer;
    private final ReminderService reminders;

    public ClinicsController(AppConfig config, QueueService queue, TokenService tokens, ClinicService clinics,
                             Notifier notifier, ObjectMapper json, QueueWriter writer, ReminderService reminders) {
        this.writer = writer;
        this.reminders = reminders;
        this.config = config;
        this.queue = queue;
        this.tokens = tokens;
        this.clinics = clinics;
        this.notifier = notifier;
        this.json = json;
    }

    private boolean atCapacity(QueueState state) {
        return !state.tokens().isEmpty() && writer.full(state.tokens().getLast().tokenNumber());
    }

    // ---- public ----

    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("clinic_slug", config.clinicSlug());
        data.put("notifier", config.notifier());
        data.put("time", queue.now().toString());

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", true);
        body.put("message", "QueueLite running");
        body.put("data", data);
        return body;
    }

    @GetMapping("/clinic")
    @RateLimited(Budget.PUBLIC)
    public ApiResponse<Clinic.Public> clinic() {
        return ApiResponse.ok(clinics.configured().toPublic());
    }

    /**
     * The waiting-room board. Public and unauthenticated, so it carries no
     * names and no phone numbers - only numbers and counts. Token numbers run
     * 1, 2, 3..., which is exactly why nothing here identifies anybody.
     */
    @GetMapping("/clinics/{slug}/board")
    @RateLimited(Budget.PUBLIC)
    public ApiResponse<Map<String, Object>> board(@PathVariable String slug,
                                                  @RequestParam(name = "token", required = false) String token) {
        Clinic clinic = clinics.resolve(slug);
        QueueState state = queue.state(clinic, false);

        Map<String, Object> board = new LinkedHashMap<>();
        board.put("clinic", clinic.toPublic());
        board.put("queue_read_only", clinic.queueReadOnly());
        board.put("paused_until", clinic.paused(queue.now()) ? clinic.pausedUntil() : null);
        board.put("registration_closed", queue.today().equals(clinic.closedOn()) || atCapacity(state));
        board.put("current_token_number", state.currentTokenNumber());
        board.put("waiting_count", state.waitingCount());
        board.put("seen_count", state.seenCount());
        board.put("minutes_per_patient", state.minutesPerPatient());
        board.put("pace_measured", state.paceMeasured());
        // The last few called, so someone glancing up can tell the queue is
        // moving rather than stuck.
        board.put("recently_called", state.tokens().stream()
                .filter(candidate -> candidate.calledInAt() != null)
                .sorted(Comparator.comparing(Token::calledInAt).reversed())
                .limit(5)
                .map(Token::tokenNumber)
                .toList());

        // Optional lookup: "I was told I am number 47."
        Long requested = Requests.wholeNumber(token);

        if (requested != null && requested > 0) {
            Token found = state.tokens().stream()
                    .filter(candidate -> candidate.tokenNumber() == requested)
                    .findFirst()
                    .orElse(null);

            Map<String, Object> lookup = new LinkedHashMap<>();

            if (found == null) {
                lookup.put("token_number", requested);
                lookup.put("found", false);
            } else {
                lookup.put("token_number", found.tokenNumber());
                lookup.put("found", true);
                lookup.put("status", found.status());
                WaitWindow.describe(lookup, clinic, state, found, queue.now());
            }

            board.put("lookup", lookup);
        }

        return ApiResponse.ok(board);
    }

    /**
     * A patient's tracking page. Reachable by anyone holding the link - the
     * unguessable token id is the capability - so it never returns a phone number.
     */
    @GetMapping("/clinics/{slug}/tokens/{tokenId}")
    @RateLimited(Budget.PUBLIC)
    public ApiResponse<Map<String, Object>> token(@PathVariable String slug, @PathVariable String tokenId) {
        UUID id = Requests.uuid(tokenId, "Token not found");
        Clinic clinic = clinics.resolve(slug);
        QueueState state = queue.state(clinic, false);

        Token token = tokens.findForTracking(clinic, state, id);

        Map<String, Object> publicToken = new LinkedHashMap<>();
        publicToken.put("id", token.id());
        publicToken.put("token_number", token.tokenNumber());
        // A ticket URL is a bearer link. Omit surnames and old identities.
        if (queue.today().equals(token.tokenDay()) && token.isActive())
            publicToken.put("patient_name", token.patientName().strip().split("\\s+")[0]);
        publicToken.put("remote", token.remote());
        publicToken.put("checked_in_at", token.checkedInAt());
        publicToken.put("notify_allowed", token.notifyAllowed());
        publicToken.put("status", token.status());
        publicToken.put("created_at", token.createdAt());
        publicToken.put("called_in_at", token.calledInAt());

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("token", publicToken);
        data.put("clinic", clinic.toPublic());
        data.put("queue_read_only", clinic.queueReadOnly());
        data.put("current_token_number", state.currentTokenNumber());
        data.put("waiting_count", state.waitingCount());
        WaitWindow.describe(data, clinic, state, token, queue.now());
        return ApiResponse.ok(data);
    }

    // ---- staff ----

    @GetMapping("/clinics/{slug}/queue/today")
    @StaffOnly
    public ApiResponse<Map<String, Object>> today(@PathVariable String slug) {
        Clinic clinic = clinics.resolve(slug);
        QueueState state = queue.state(clinic, false);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("tokens", state.tokens());
        data.put("clinic", clinic.toPublic());
        data.put("queue_read_only", clinic.queueReadOnly());
        data.put("current_token_number", state.currentTokenNumber());
        data.put("waiting_count", state.waitingCount());
        data.put("seen_count", state.seenCount());
        data.put("no_show_count", state.noShowCount());
        data.put("total_today", state.totalToday());
        data.put("policy_version", clinic.policyVersion());
        data.put("daily_limit", writer.capacity());
        data.put("at_capacity", atCapacity(state));
        data.put("paused_until", clinic.paused(queue.now()) ? clinic.pausedUntil() : null);
        data.put("registration_closed", queue.today().equals(clinic.closedOn()) || atCapacity(state));
        data.put("minutes_per_patient", state.minutesPerPatient());
        data.put("pace_measured", state.paceMeasured());
        // The desk repeats this figure to patients, so it is told where the
        // figure came from.
        data.put("pace_source", state.paceSource());
        data.put("reminder_lead_patients", config.reminderLeadPatients());
        // Configured is not the same as deliverable.
        data.put("auto_reminders", !clinic.queueReadOnly() && notifier.isWhatsAppEnabled() && notifier.canSendHeadsUp());
        data.put("messaging_enabled", !clinic.queueReadOnly() && notifier.isWhatsAppEnabled());
        return ApiResponse.ok(data);
    }

    @PostMapping("/clinics/{slug}/tokens")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ResponseEntity<ApiResponse<Map<String, Object>>> createToken(
            @PathVariable String slug, @RequestBody(required = false) JsonNode body) {
        Clinic clinic = clinics.resolve(slug);
        TokenService.IssuedToken issued = tokens.issue(clinic, registration(body, false));
        Token token = issued.token();
        // A new issue invalidates the old snapshot before reminders run. Reuse
        // their post-commit read when available. Replays need a fresh lookup.
        QueueState state = queue.state(clinic, issued.replay());
        Map<String, Object> data = json.convertValue(token, MAP);
        data.put("tracking_url", notifier.trackingUrl(clinic.slug(), token.id()));
        WaitWindow.describe(data, clinic, state, token, queue.now());
        data.put("notified", issued.notified() && notifier.isWhatsAppEnabled());
        data.put("replayed", issued.replay());
        return ResponseEntity.status(issued.replay() ? HttpStatus.OK : HttpStatus.CREATED).body(ApiResponse.ok(data));
    }

    private static QueueWriter.Registration registration(JsonNode body, boolean remote) {
        String name = Requests.text(body, "patient_name");
        String phone = Requests.text(body, "patient_phone");
        if (name.length() < 2 || name.length() > 80 || name.chars().anyMatch(Character::isISOControl))
            throw ApiException.badRequest("Enter a name between 2 and 80 characters.");
        if (!TEN_DIGITS.matcher(phone).matches()) throw ApiException.badRequest("Enter a ten-digit mobile number.");
        UUID key = remote || body.has("request_id") ? uuid(body, "request_id") : null;
        return new QueueWriter.Registration(name, phone, key,
                !remote && body.path("notify_allowed").isBoolean() && body.path("notify_allowed").asBoolean(),
                !remote && body.path("separate").isBoolean() && body.path("separate").asBoolean(),
                remote ? uuid(body, "invite") : null);
    }

    private static UUID uuid(JsonNode body, String key) {
        return Requests.uuid(Requests.text(body, key), "Check the link or refresh the queue.");
    }

    // Holding a private ticket permits opting out only. Enabling messages
    // requires a new, explicitly confirmed registration with staff.
    @PostMapping("/clinics/{slug}/tokens/{tokenId}/mute")
    @RateLimited(Budget.WRITE)
    public ApiResponse<Boolean> mute(@PathVariable String slug, @PathVariable String tokenId) {
        Clinic clinic = clinics.resolve(slug);
        writer.mute(clinic, Requests.uuid(tokenId, "Token not found"));
        queue.invalidate(clinic.id());
        return ApiResponse.ok(true);
    }

    @PostMapping("/clinics/{slug}/invitations")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ApiResponse<QueueWriter.Invitation> invite(@PathVariable String slug) {
        return ApiResponse.ok(writer.invite(clinics.resolve(slug)));
    }

    @PostMapping("/clinics/{slug}/join/preview")
    @RateLimited(Budget.PREVIEW)
    public ApiResponse<QueueWriter.JourneyPreview> preview(@PathVariable String slug, @RequestBody JsonNode body) {
        return ApiResponse.ok(writer.preview(clinics.resolve(slug), uuid(body, "invite")));
    }

    @PostMapping("/clinics/{slug}/join")
    @RateLimited(Budget.JOIN)
    public ApiResponse<Map<String, Object>> join(@PathVariable String slug, @RequestBody JsonNode body) {
        if (!body.path("consent").isBoolean() || !body.path("consent").asBoolean())
            throw ApiException.badRequest("Consent is required for online registration.");
        var issued = tokens.issue(clinics.resolve(slug), registration(body, true));
        return ApiResponse.ok(Map.of("id", issued.token().id(), "token_number", issued.token().tokenNumber()));
    }

    @PostMapping("/clinics/{slug}/availability")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ApiResponse<Clinic.Public> availability(@PathVariable String slug, @RequestBody JsonNode body) {
        Integer version = version(body, "policy_version");
        if (version == null) throw ApiException.badRequest("Missing clinic version.");
        writer.policy(clinics.resolve(slug), version, Requests.text(body, "action"));
        Clinic updated = clinics.resolve(slug);
        if (!updated.paused(queue.now())) reminders.runInBackground(updated);
        return ApiResponse.ok(updated.toPublic());
    }

    private static Integer version(JsonNode body, String key) {
        if (body == null || !body.has(key)) return null;
        JsonNode value = body.get(key);
        if (!value.isIntegralNumber() || !value.canConvertToInt() || value.asInt() < 0)
            throw ApiException.badRequest("Invalid queue version.");
        return value.asInt();
    }

    @PatchMapping("/clinics/{slug}/tokens/{tokenId}/call-in")
    @StaffOnly(manager = true)
    @RateLimited(Budget.WRITE)
    public ApiResponse<Token> callIn(@PathVariable String slug, @PathVariable String tokenId) {
        return ApiResponse.ok(tokens.call(clinics.resolve(slug), Requests.uuid(tokenId, "Token not found"), null));
    }

    @PostMapping("/clinics/{slug}/call-next")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ApiResponse<Token> callNext(@PathVariable String slug, @RequestBody(required = false) JsonNode body) {
        // Existing clients send an empty POST. A guarded call must specify both identities.
        QueueWriter.Expected expected = null;
        if (body != null) {
            if (!body.has("expected_current")) throw ApiException.badRequest("Missing current visit.");
            expected = new QueueWriter.Expected(uuid(body, "expected_next"),
                    body.get("expected_current").isNull() ? null : uuid(body, "expected_current"),
                    version(body, "revision"), version(body, "current_revision"));
        }
        if (config.namedAccess() && (expected == null || expected.revision() == null
                || (expected.current() != null && expected.currentRevision() == null)))
            throw ApiException.badRequest("Refresh the queue before calling.");
        return ApiResponse.ok(tokens.call(clinics.resolve(slug), null, expected));
    }

    @PatchMapping("/clinics/{slug}/tokens/{tokenId}/{action:done|no-show|restore|push-back|check-in|cancel}")
    @StaffOnly
    @RateLimited(Budget.WRITE)
    public ApiResponse<Token> change(@PathVariable String slug, @PathVariable String tokenId,
                                     @PathVariable String action, @RequestBody(required = false) JsonNode body) {
        UUID id = Requests.uuid(tokenId, "Token not found");
        Long places = Requests.wholeNumber(body == null ? null : body.get("places"));
        if ("push-back".equals(action) && (places == null || places < 1 || places > 50))
            throw ApiException.badRequest("places must be a whole number between 1 and 50");
        if (config.namedAccess() && version(body, "revision") == null)
            throw ApiException.badRequest("Refresh the queue before making a change.");
        String target = switch (action) {
            case "no-show" -> Token.NO_SHOW;
            case "restore" -> Token.WAITING;
            case "cancel" -> Token.CANCELLED;
            default -> action;
        };
        return ApiResponse.ok(tokens.change(clinics.resolve(slug), id, version(body, "revision"), target,
                places == null ? 0 : places.intValue()));
    }
}
