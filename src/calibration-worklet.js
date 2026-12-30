class CalibrationLevel extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0]?.[0];
    if (samples?.length) {
      let energy = 0;
      for (const sample of samples) energy += sample * sample;
      this.port.postMessage({ time: currentTime, rms: Math.sqrt(energy / samples.length) });
    }
    return true;
  }
}
registerProcessor('calibration-level', CalibrationLevel);
