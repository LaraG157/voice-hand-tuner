// Voice pitch shifter (a simple version of a method called PSOLA).
// It copies one vocal cycle at a time and spaces the copies closer or further
// apart. The shape of each cycle stays the same, so your voice keeps its tone.
const SIZE = 16384; // how much audio we remember (must be a power of 2)
const MASK = SIZE - 1;

class VoiceShifter extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [{ name: "semitones", defaultValue: 0, automationRate: "k-rate" }];
  }

  constructor() {
    super();
    this.minPeriod = Math.floor(sampleRate / 900); // highest note we track
    this.maxPeriod = Math.floor(sampleRate / 90);  // lowest note we track
    this.delay = Math.ceil(this.maxPeriod * 2.6);  // about 29 ms
    this.input = new Float32Array(SIZE);
    this.output = new Float32Array(SIZE);
    this.weight = new Float32Array(SIZE);
    this.now = 0;          // samples received so far
    this.period = 256;     // length of one vocal cycle, in samples
    this.voiced = false;   // singing a note, or breath / silence?
    this.sinceCheck = 0;
    this.marks = [{ at: 0, period: 256 }]; // where each cycle is
    this.next = 0;         // where the next output cycle goes
  }

  // find the length of one cycle by looking for where the sound repeats
  findPitch() {
    const x = this.input;
    const length = this.maxPeriod;
    const start = this.now - length - this.maxPeriod;
    if (start < 0) return;
    const score = new Float32Array(this.maxPeriod + 1);
    let sum = 0;
    for (let lag = 1; lag <= this.maxPeriod; lag++) {
      let diff = 0;
      for (let i = 0; i < length; i += 2) {
        const d = x[(start + i) & MASK] - x[(start + i + lag) & MASK];
        diff += d * d;
      }
      sum += diff;
      score[lag] = sum > 0 ? (diff * lag) / sum : 1; // near 0 = good match
    }
    for (let lag = this.minPeriod; lag < this.maxPeriod; lag++) {
      if (score[lag] < 0.2) {
        while (lag < this.maxPeriod && score[lag + 1] < score[lag]) lag++;
        this.period = lag;
        this.voiced = true;
        return;
      }
    }
    this.voiced = false;
    this.period = 256;
  }

  // mark the start of each new cycle in the incoming sound
  addMarks() {
    let last = this.marks[this.marks.length - 1];
    while (last.at + this.period * 1.25 < this.now) {
      let at = last.at + this.period;
      if (this.voiced) {
        // line the mark up with the matching point of the previous cycle
        const reach = Math.floor(this.period / 8);
        const half = Math.floor(this.period / 2);
        let best = -Infinity;
        let bestShift = 0;
        for (let shift = -reach; shift <= reach; shift++) {
          let match = 0;
          for (let i = -half; i < half; i += 4) {
            const a = at + shift + i;
            if (a < this.now) match += this.input[a & MASK] * this.input[(last.at + i) & MASK];
          }
          if (match > best) { best = match; bestShift = shift; }
        }
        at += bestShift;
      }
      last = { at, period: this.period };
      this.marks.push(last);
    }
    while (this.marks.length > 2 && this.marks[1].at < this.now - SIZE / 2) this.marks.shift();
  }

  // copy cycles into the output, spaced according to the new pitch
  addGrains(ratio, end) {
    while (this.next <= end) {
      let mark = this.marks[0];
      for (const m of this.marks) {
        if (Math.abs(m.at - this.next) < Math.abs(mark.at - this.next)) mark = m;
      }
      const half = mark.period;
      const centre = Math.round(this.next);
      for (let i = -half; i < half; i++) {
        if (centre + i < 0 || mark.at + i < 0) continue;
        const fade = 0.5 + 0.5 * Math.cos((Math.PI * i) / half);
        this.output[(centre + i) & MASK] += fade * this.input[(mark.at + i) & MASK];
        this.weight[(centre + i) & MASK] += fade;
      }
      this.next += this.voiced ? mark.period / ratio : mark.period;
    }
  }

  process(inputs, outputs, parameters) {
    const source = inputs[0][0];
    const out = outputs[0][0];
    for (let i = 0; i < out.length; i++) {
      this.input[(this.now + i) & MASK] = source ? source[i] : 0;
    }
    this.now += out.length;

    this.sinceCheck += out.length;
    if (this.sinceCheck >= 512) {
      this.findPitch();
      this.sinceCheck = 0;
    }
    this.addMarks();

    const first = this.now - out.length - this.delay;
    const ratio = Math.pow(2, parameters.semitones[0] / 12);
    this.addGrains(ratio, first + out.length + this.maxPeriod);

    for (let i = 0; i < out.length; i++) {
      const j = (first + i) & MASK;
      const t = first + i;
      out[i] = t >= 0 ? this.output[j] / Math.max(1, this.weight[j]) : 0;
      if (t >= 0) { this.output[j] = 0; this.weight[j] = 0; }
    }
    return true;
  }
}

registerProcessor("voice-shifter", VoiceShifter);
