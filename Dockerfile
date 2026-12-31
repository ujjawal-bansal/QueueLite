# QueueLite: Spring Boot API + the React app, in one image.
#
# Render builds this (see render.yaml). The same image also serves the React
# build, so a single service can run the whole app; the Vercel frontend keeps
# working unchanged alongside it.

# ---- 1. React frontend ----
FROM node:22-alpine AS frontend
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Empty means "same origin": the page and the API are served together.
ENV VITE_API_BASE_URL=""
RUN npm run build

# ---- 2. Spring Boot API ----
FROM maven:3.9-eclipse-temurin-21 AS backend
WORKDIR /app/backend
COPY backend/pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY backend/src ./src
COPY --from=frontend /app/frontend/dist ./src/main/resources/static
# The tests need an embedded Postgres; they run in CI and locally, not here.
RUN mvn -q -B package -DskipTests
RUN java -Djarmode=tools -jar target/queuelite-api.jar extract --destination /app/extracted

# ---- 3. Runtime ----
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S queuelite && adduser -S queuelite -G queuelite
COPY --from=backend /app/extracted/ ./

# Sized for Render's free tier (512 MB): the heap takes most of it, the serial
# collector keeps the overhead small.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -Xss512k"
ENV APP_ENV=production
# Preload Spring's startup classes once per image with an isolated, disposable
# configuration. The runtime still validates its own environment and sessions.
RUN if [ ! -f "$JAVA_HOME/lib/server/classes.jsa" ]; then java -Xshare:dump; fi && \
    DATABASE_URL=postgresql://build:unused@127.0.0.1:1/build \
    FRONTEND_URL=https://example.invalid CLINIC_SLUG=build NOTIFIER=console \
    SESSION_SECRET=unused-build-only-session-placeholder STAFF_PASSCODE_HASH=unused \
    java -XX:ArchiveClassesAtExit=app.jsa -Dspring.context.exit=onRefresh -jar queuelite-api.jar && \
    test -s app.jsa
USER queuelite
EXPOSE 3001
ENTRYPOINT ["java", "-Xshare:auto", "-XX:SharedArchiveFile=app.jsa", "-jar", "queuelite-api.jar"]
