// SPDX-License-Identifier: GPL-3.0-or-later
export function classifyFailure({ target, error = '', uiError = '', engineLog = [] } = {}) {
  const text = [error, uiError, ...engineLog].join('\n');
  // Attribute the already identified user-visible phase before inspecting
  // transport text. Appium appears in later save commands too, and old engine
  // logs can retain a previous ETIMEDOUT after the current failure.
  if (/engine startup/i.test(error) && /shaderSource|WebGLShader|context lost/i.test(uiError)) return 'webgl-engine-startup';
  if (/engine startup/i.test(error)) return 'engine-startup';
  if (/native save/i.test(error)) return 'native-save';
  const simulatorControl = /xcrun(?:\s+simctl)?|Appium\s+(?:GET|POST|PUT|DELETE)\s+\/session(?:\/[^\s:]+)?/i.test(error);
  const timedOut = /\b(?:ETIMEDOUT|timed? out|timeout|headers? timeout|HTTP response idle)\b/i.test(error);
  if (target === 'ios-safari' && simulatorControl && timedOut) return 'simulator-control-timeout';
  if (timedOut || (!error && /\b(?:ETIMEDOUT|timed? out|timeout|headers? timeout|HTTP response idle)\b/i.test(text))) return 'timeout';
  return 'journey-failure';
}
