import { FilesetResolver, HandLandmarker } from
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs";

const button = document.getElementById("start");
const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");
let handLandmarker;
let audioContext;
let volume;

button.addEventListener("click", async () => {
  button.disabled = true;

  // set up sound: mic -> volume control -> headphones
  audioContext = new AudioContext();
  const micStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
  });
  const mic = audioContext.createMediaStreamSource(micStream);
  volume = audioContext.createGain();
  volume.gain.value = 0; // start silent
  mic.connect(volume);
  volume.connect(audioContext.destination);

  // load the hand tracking model
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
  );
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task"
    },
    runningMode: "VIDEO",
    numHands: 2
  });

  // start the camera
  video.srcObject = await navigator.mediaDevices.getUserMedia({ video: true });
  video.addEventListener("loadeddata", () => {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    drawFrame();
  });
});

function drawFrame() {
  const result = handLandmarker.detectForVideo(video, performance.now());
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "lime";
  for (const hand of result.landmarks) {
    for (const point of hand) {
      ctx.beginPath();
      // points are 0 to 1, so scale them to pixels
      ctx.arc(point.x * canvas.width, point.y * canvas.height, 5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  let level = 0; // no hand means silence
  if (result.landmarks.length > 0) {
    const palm = result.landmarks[0][9]; // point 9 is near the middle of your hand
    level = 1 - palm.y; // y is 0 at the top, so flip it
    level = Math.min(1, Math.max(0, level));
  }
  volume.gain.setTargetAtTime(level, audioContext.currentTime, 0.05); // change smoothly

  requestAnimationFrame(drawFrame); // repeat for the next frame
}