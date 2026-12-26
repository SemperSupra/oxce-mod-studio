// SPDX-License-Identifier: GPL-3.0-or-later
export function classifyFailure({ target, error = '', uiError = '', engineLog = [] } = {}) {
  const text = [error, uiError, ...engineLog].join('\n');
  if (target === 'ios-safari' && /xcrun|Appium POST \/session|Headers Timeout Error|HTTP response idle|ETIMEDOUT/i.test(text)) return 'simulator-control-timeout';
  if (/engine startup/i.test(error) && /shaderSource|WebGLShader|context lost/i.test(uiError)) return 'webgl-engine-startup';
  if (/engine startup/i.test(error)) return 'engine-startup';
  if (/native save/i.test(error)) return 'native-save';
  if (/Timeout|ETIMEDOUT/i.test(text)) return 'timeout';
  return 'journey-failure';
}
