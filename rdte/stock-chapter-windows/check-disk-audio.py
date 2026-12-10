from array import array
import argparse
import json
import math
from pathlib import Path
import sys
import wave

TONES = (523, 701, 907)
SOURCE_RATE = 22050


def fixture(path):
    with wave.open(str(path), "wb") as track:
        track.setparams((1, 2, SOURCE_RATE, 0, "NONE", "not compressed"))
        period = SOURCE_RATE * 3 // 4
        samples = array("h", (round(7000 * math.sin(math.tau * frequency * i / SOURCE_RATE))
                              for frequency in TONES * 16 for i in range(period)))
        if sys.byteorder != "little":
            samples.byteswap()
        track.writeframes(samples.tobytes())


def classify(samples, rate):
    labels = []
    length = rate // 8
    for offset in range(0, len(samples) - length, length):
        frame = samples[offset:offset + length]
        if max(frame) - min(frame) < 400:
            continue
        rises = sum(left <= 0 < right for left, right in zip(frame, frame[1:]))
        estimate = rises * rate / length
        label = min(TONES, key=lambda tone: abs(tone - estimate))
        if abs(estimate - label) <= 16 and (not labels or labels[-1] != label):
            labels.append(label)
    return labels


def verify(path, mode):
    raw = path.read_bytes()
    assert len(raw) >= 22050 * 4 and len(raw) % 4 == 0, "Missing or incomplete stereo PCM"
    samples = array("h")
    samples.frombytes(raw)
    if sys.byteorder != "little":
        samples.byteswap()
    peak = max(abs(value) for value in samples)
    assert peak < 32767, "Unexpected clipping in test capture"
    if mode == "muted":
        assert peak <= 2, f"Muted stock output had peak {peak}"
        return {"mode": mode, "bytes": len(raw), "peak": peak}
    left = samples[::2]
    matches = {}
    for rate in (22050, 44100, 48000):
        labels = classify(left, rate)
        if any(tuple(labels[i:i + len(TONES)]) == TONES for i in range(len(labels))):
            matches[rate] = labels
    assert len(matches) == 1, f"Expected a unique playback match, found {matches}"
    rate, labels = next(iter(matches.items()))
    return {"mode": mode, "bytes": len(raw), "peak": peak, "inferred_sample_rate": rate,
            "expected_sequence_hz": TONES, "observed_sequence_hz": labels}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("fixture", "audible", "muted"))
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    if args.mode == "fixture":
        fixture(args.path)
    else:
        print(json.dumps(verify(args.path, args.mode), indent=2))
