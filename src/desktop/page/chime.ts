/** Two soft notes, A5 and D6. Made here, so there is no audio file. */
const NOTES = [
  { frequency: 880, at: 0 },
  { frequency: 1174.66, at: 0.18 },
] as const;
const NOTE_SECONDS = 0.9;
const VOLUME = 0.25;
const SILENCE = 0.0001;

export function playChime(): void {
  const audio = new AudioContext();
  let last: OscillatorNode | undefined;
  for (const { frequency, at } of NOTES) {
    const start = audio.currentTime + at;
    const end = start + NOTE_SECONDS;
    const volume = audio.createGain();
    // It rises and fades: a sudden change would click.
    volume.gain.setValueAtTime(SILENCE, start);
    volume.gain.exponentialRampToValueAtTime(VOLUME, start + 0.02);
    volume.gain.exponentialRampToValueAtTime(SILENCE, end);
    volume.connect(audio.destination);
    last = audio.createOscillator();
    last.frequency.value = frequency;
    last.connect(volume);
    last.start(start);
    last.stop(end);
  }
  // It frees the sound card until the next time.
  last!.onended = () => void audio.close();
}
