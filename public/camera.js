// camera.js — Pip's front camera, opened only on request and closed straight after.
//
//   const cam = await openCamera(videoEl);   // front camera into a <video>; throws NotAllowedError etc.
//   const photo = snap(videoEl);             // { type: 'image/jpeg', data: base64, width, height }
//   closeCamera(cam);                        // stop every track: the camera light goes off
//
// Video only, never audio: the microphone belongs to the wake word and speech recognition (see the
// "One microphone" rules in CLAUDE.md), and asking for audio here would fight them for it.
// This is the first step toward face recognition (M8): the same open/snap/close will feed an
// on-device face detector later, and frames for that will never leave the phone.

export const cameraSupported = () => !!globalThis.navigator?.mediaDevices?.getUserMedia;
export const PHOTO_MAX = 640;     // longest side in pixels: plenty for "what am I holding?", cheap to send
export const PHOTO_QUALITY = 0.72;

// Scale (width, height) down to fit within max on the longest side, keeping the shape.
export function fitWithin(width, height, max = PHOTO_MAX) {
  const k = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

export async function openCamera(video) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  video.muted = true;
  video.playsInline = true; // iOS: play in place, not fullscreen
  video.srcObject = stream;
  await video.play().catch(() => {});
  // Wait for real frames: the first moments can be black while the sensor adjusts.
  await new Promise(resolve => {
    if (video.videoWidth) return resolve();
    video.addEventListener('loadedmetadata', resolve, { once: true });
    setTimeout(resolve, 2000);
  });
  return stream;
}

export function snap(video, { max = PHOTO_MAX, quality = PHOTO_QUALITY, mirror = false } = {}) {
  const { width, height } = fitWithin(video.videoWidth || 640, video.videoHeight || 480, max);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d');
  if (mirror) { g.translate(width, 0); g.scale(-1, 1); }
  g.drawImage(video, 0, 0, width, height);
  const url = canvas.toDataURL('image/jpeg', quality);
  return { type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1), width, height };
}

export function closeCamera(stream, video) {
  stream?.getTracks().forEach(t => t.stop());
  if (video) video.srcObject = null;
}
