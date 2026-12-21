// Host-side CAPE input adapter. SDL key-repeat is a hint, not a widget API.
export function bindCedarInputBridge(window) {
  let available = false, active = null, observed = false;
  const publish = detail => window.dispatchEvent(new CustomEvent('cedar-text-focus', { detail }));
  window.addEventListener('oxce-sdl-text-focus', event => {
    if (!available) return;
    const hint = event.detail;
    if (!hint || !Number.isSafeInteger(hint.serial) || hint.serial < 1 || typeof hint.focused !== 'boolean') return;
    observed = true;
    if (hint.focused) {
      active = hint.serial;
      publish({ id:active, focused:true, source:'sdl-key-repeat-hint', value:null });
    } else if (active === hint.serial) {
      publish({ id:active, focused:false, source:'sdl-key-repeat-hint', value:null });
      active = null;
    }
  });
  return {
    setAvailable(value) {
      available = !!value;
      if (!available && active !== null) {
        publish({ id:active, focused:false, source:'sdl-key-repeat-hint', value:null });
        active = null;
      }
    },
    observation:() => ({ focusHint:observed ? 'observed' : 'not-observed', widgetIdentity:'unavailable', textValue:'unavailable' })
  };
}
