import { FilesetResolver, HandLandmarker } from
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs";

const button = document.getElementById("start");
const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");

// SETTINGS (in semitones), also changeable from the menus on the page
const TUNES = [0, 4, 7, -12];    // right hand: index, middle, ring, pinky
const HARMONIES = [4, 7, 12];    // left hand: added in this order
const FINGERTIPS = [8, 12, 16, 20];

let handLandmarker, audioContext, volume, reverbAmount, lead;
let harmonies = [];
let tune = 0;

const NAMES = ["Index", "Middle", "Ring", "Pinky"];
const settings = document.getElementById("settings");

// make one row of drop-downs that edits the numbers in a list
function makeMenus(title, list) {
  const row = document.createElement("p");
  row.append(title + ": ");

  list.forEach((current, i) => {
    const menu = document.createElement("select");
    for (let n = -12; n <= 12; n++) {
      const text = n > 0 ? "+" + n : String(n);
      menu.add(new Option(text, n, false, n === current));
    }
    menu.addEventListener("change", () => {
      list[i] = Number(menu.value);
    });

    const label = document.createElement("label");
    label.append(" " + NAMES[i] + " ", menu);
    row.append(label);
  });

  settings.append(row);
}

makeMenus("Right hand pitch", TUNES);
makeMenus("Left hand harmonies", HARMONIES);

// one copy of your voice that can be moved up or down
function makeShifter(mic) {
  const node = new AudioWorkletNode(audioContext, "voice-shifter", {
    channelCount: 1,
    channelCountMode: "explicit",
    outputChannelCount: [1]
  });
  mic.connect(node);
  return { node, pitch: node.parameters.get("semitones") };
}

button.addEventListener("click", async () => {
  button.disabled = true;
  audioContext = new AudioContext({ latencyHint: "interactive" });
  await audioContext.audioWorklet.addModule("shifter.js");

  const micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      latency: 0
    }
  });
  const mic = audioContext.createMediaStreamSource(micStream);

  volume = audioContext.createGain();
  volume.gain.value = 0;
  volume.connect(audioContext.destination);
  setUpReverb();

  // your main voice
  lead = makeShifter(mic);
  lead.node.connect(volume);

  // extra copies of your voice, silent until needed
  harmonies = HARMONIES.map(() => {
    const shifter = makeShifter(mic);
    const gain = audioContext.createGain();
    gain.gain.value = 0;
    shifter.node.connect(gain);
    gain.connect(volume);
    return { shifter, gain };
  });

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

  video.srcObject = await navigator.mediaDevices.getUserMedia({ video: true });
  video.addEventListener("loadeddata", () => {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    drawFrame();
  });
});

function setUpReverb() {
  const length = audioContext.sampleRate * 2;
  const echo = audioContext.createBuffer(2, length, audioContext.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = echo.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3);
    }
  }
  const reverb = audioContext.createConvolver();
  reverb.buffer = echo;
  reverbAmount = audioContext.createGain();
  reverbAmount.gain.value = 0;
  volume.connect(reverb);
  reverb.connect(reverbAmount);
  reverbAmount.connect(audioContext.destination);
}

// distance between two points on screen, in pixels
function distance(a, b) {
  return Math.hypot((a.x - b.x) * canvas.width, (a.y - b.y) * canvas.height);
}

// which finger is the thumb touching? 0 = index ... 3 = pinky, -1 = none
function touchedFinger(hand) {
  const handSize = distance(hand[0], hand[9]); // so it works near or far
  let best = -1;
  let closest = handSize * 0.35;
  FINGERTIPS.forEach((tip, i) => {
    const d = distance(hand[4], hand[tip]);
    if (d < closest) {
      closest = d;
      best = i;
    }
  });
  return best;
}

function drawFrame() {
  const result = handLandmarker.detectForVideo(video, performance.now());
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "lime";

  let harmonyCount = 0;

  result.landmarks.forEach((hand, i) => {
    for (const point of hand) {
      ctx.beginPath();
      ctx.arc(point.x * canvas.width, point.y * canvas.height, 5, 0, 2 * Math.PI);
      ctx.fill();
    }

    const finger = touchedFinger(hand);
    // "Right" from the model matches my right hand with this camera
    const isRightHand = result.handedness[i][0].categoryName === "Right";

    if (isRightHand && finger >= 0) tune = TUNES[finger];
    if (!isRightHand && finger >= 0 && finger < 3) harmonyCount = finger + 1;
  });

  const now = audioContext.currentTime;
  lead.pitch.value = tune;
  harmonies.forEach((harmony, i) => {
    harmony.shifter.pitch.value = tune + HARMONIES[i];
    harmony.gain.gain.setTargetAtTime(i < harmonyCount ? 0.35 : 0, now, 0.05);
  });

  let wet = 0;
  if (result.landmarks.length === 2) {
    const a = result.landmarks[0][9];
    const b = result.landmarks[1][9];
    wet = 0.3 * Math.min(1, Math.hypot(a.x - b.x, a.y - b.y));
  }
  reverbAmount.gain.setTargetAtTime(wet, now, 0.05);
  volume.gain.setTargetAtTime(result.landmarks.length > 0 ? 1 : 0, now, 0.05);

  requestAnimationFrame(drawFrame);
}
