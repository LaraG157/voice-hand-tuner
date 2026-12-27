const button = document.getElementById("start");
const video = document.getElementById("webcam");

button.addEventListener("click", async () => {
  const stream = await navigator.mediaDevices.getUserMedia({ video: true });
  video.srcObject = stream;
});