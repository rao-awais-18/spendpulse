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

export const sounds = {
  click: () => playTone(520, 0.05, "triangle", 0.04),
  success: () => {
    playTone(587.33, 0.12, "sine", 0.07, 0);
    playTone(880, 0.18, "sine", 0.07, 0.09);
  },
  spike: () => {
    playTone(620, 0.14, "sawtooth", 0.05, 0);
    playTone(440, 0.16, "sawtooth", 0.05, 0.12);
    playTone(620, 0.18, "sawtooth", 0.05, 0.25);
  },
};