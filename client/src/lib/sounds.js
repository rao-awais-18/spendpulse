let audioCtx = null;

function getCtx() {
  if (!audioCtx && typeof window !== "undefined") {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) audioCtx = new AudioContext();
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume();
  }
  return audioCtx;
}

export function playTone(freq, duration = 0.12, type = "sine", volume = 0.08, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
  gain.gain.setValueAtTime(volume, ctx.currentTime + delay);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(ctx.currentTime + delay);
  osc.stop(ctx.currentTime + delay + duration);
}

function playFile(path, volume = 0.5) {
  const audio = new Audio(path);
  audio.volume = volume;
  audio.play().catch(() => {});
}

export const sounds = {
  click: () => playFile("/sounds/click.wav", 0.35),
  success: () => playFile("/sounds/success-beep.wav", 0.5),
  spike: () => playFile("/sounds/deep-warning-beep.wav", 0.6),
};