import * as faceapi from '@vladmandic/face-api';

let modelsLoadPromise = null;

/**
 * Load lightweight neural face detection, 68-point landmark, and 128-D recognition
 * models once from local `/models` static assets.
 */
export async function loadFaceModels() {
  if (!modelsLoadPromise) {
    modelsLoadPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('/models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/models'),
    ]).catch((err) => {
      modelsLoadPromise = null;
      throw err;
    });
  }
  await modelsLoadPromise;
}

/**
 * Detect a single prominent face from a live HTMLVideoElement and return its
 * 128-dimensional embedding vector plus detection confidence.
 */
export async function detectSingleDescriptor(videoEl) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
    return null;
  }

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.55,
  });

  const detection = await faceapi
    .detectSingleFace(videoEl, options)
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection || !detection.descriptor) {
    return null;
  }

  return {
    descriptor: Array.from(detection.descriptor),
    score: detection.detection.score,
    box: detection.detection.box,
  };
}

export function stopMediaStream(stream) {
  if (!stream) return;
  try {
    stream.getTracks().forEach((track) => track.stop());
  } catch {
    // ignore cleanup errors
  }
}
