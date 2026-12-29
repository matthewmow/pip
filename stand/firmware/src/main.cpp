// Pip's stand. Joins Wi-Fi, keeps a secure WebSocket open to the pip-stand Worker, and eases two
// servos through the moves it's sent. All the choreography lives in Pip (public/stand.js), so
// new moves don't need the board flashed again.
#include <Arduino.h>
#include <ArduinoJson.h>
#include <WebSocketsClient.h>
#include <WiFi.h>
#include <WiFiMulti.h>
#include "motion.h"
#if __has_include("config.h")
#include "config.h"
#else
#error "Copy include/config.example.h to include/config.h and fill it in"
#endif

extern const uint8_t caBundle[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t caBundleEnd[] asm("_binary_x509_crt_bundle_end");

static const struct { const char *ssid, *pass; } NETWORKS[] = {WIFI_NETWORKS};
static WiFiMulti wifi;
static WebSocketsClient ws;
static SemaphoreHandle_t headLock; // moves arrive on one task and play on another
static Motion head({PAN_LIMIT, TILT_UP_LIMIT, TILT_DOWN_LIMIT, MAX_DEG_PER_SEC});

// 50 Hz, 14 bits. 500-2500 us covers a servo's whole range (180 or 270 degrees), centred on 1500.
static void servo(uint8_t pin, float deg, float range) {
  const float us = constrain(1500 + deg * 2000 / range, 700, 2300);
  ledcWrite(pin, (uint32_t)(us * 16384 / 20000));
}
static void aim() {
  servo(PAN_PIN, PAN_TRIM + (PAN_INVERT ? -head.pan : head.pan), PAN_RANGE);
  servo(TILT_PIN, TILT_TRIM + (TILT_INVERT ? -head.tilt : head.tilt), TILT_RANGE);
}

static void onMessage(uint8_t* data, size_t len) {
  JsonDocument doc;
  if (deserializeJson(doc, data, len) || doc["t"] != "go") return;
  Frame frames[Motion::MAX_FRAMES];
  size_t n = 0;
  for (JsonArray f : doc["frames"].as<JsonArray>()) {
    if (n == Motion::MAX_FRAMES) break;
    frames[n++] = {f[0].as<float>(), f[1].as<float>(), f[2].as<uint32_t>()};
  }
  xSemaphoreTake(headLock, portMAX_DELAY);
  head.start(frames, n, millis());
  xSemaphoreGive(headLock);
}

static void onSocket(WStype_t type, uint8_t* data, size_t len) {
  if (type == WStype_CONNECTED) Serial.println("Connected to Pip");
  else if (type == WStype_DISCONNECTED) Serial.println("Not connected to Pip, trying again");
  else if (type == WStype_TEXT) onMessage(data, len);
}

// Joining Wi-Fi blocks for seconds, so it gets its own task and the head keeps moving smoothly.
static void wifiTask(void*) {
  for (;;) {
    if (WiFi.status() != WL_CONNECTED && wifi.run(10000) == WL_CONNECTED)
      Serial.printf("Wi-Fi: %s, address %s\n", WiFi.SSID().c_str(), WiFi.localIP().toString().c_str());
    delay(2000);
  }
}
static void socketTask(void*) {
  static const String auth = String("Authorization: Bearer ") + STAND_KEY;
  ws.setExtraHeaders(auth.c_str());
  ws.onEvent(onSocket);
  ws.setReconnectInterval(5000);
  ws.enableHeartbeat(25000, 5000, 2);
  ws.beginSslWithBundle(STAND_HOST, 443, "/device", caBundle, caBundleEnd - caBundle, "");
  for (;;) {
    if (WiFi.status() == WL_CONNECTED) ws.loop();
    delay(5);
  }
}

void setup() {
  Serial.begin(115200);
  headLock = xSemaphoreCreateMutex();
  ledcAttach(PAN_PIN, 50, 14);
  ledcAttach(TILT_PIN, 50, 14);
  aim(); // centre: fit the servo horns with the stand powered and sitting here
  WiFi.mode(WIFI_STA);
  Serial.printf("\nPip's stand. MAC address: %s\n", WiFi.macAddress().c_str());
  for (auto& n : NETWORKS) wifi.addAP(n.ssid, n.pass);
  xTaskCreate(wifiTask, "wifi", 6144, nullptr, 1, nullptr);
  xTaskCreate(socketTask, "socket", 12288, nullptr, 1, nullptr);
}

void loop() {
  xSemaphoreTake(headLock, portMAX_DELAY);
  head.update(millis());
  aim();
  xSemaphoreGive(headLock);
  delay(10);
}
