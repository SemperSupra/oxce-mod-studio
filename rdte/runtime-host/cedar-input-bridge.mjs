// Host-side CAPE input adapter. SDL key-repeat is a hint, not a widget API.
export function bindCedarInputBridge(window) {
  let available = false, active = null, observed = false, rich = false, widget = null, serial = 0;
  const publish = detail => window.dispatchEvent(new CustomEvent('cedar-text-focus', { detail }));
  window.addEventListener('oxce-sdl-text-focus', event => {
    if (!available || rich) return;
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
  window.addEventListener('oxce-modlab-text-focus', event => {
    const focus = event.detail;
    if (!available || !focus || !Number.isSafeInteger(focus.widget) || focus.widget <= 0 ||
        typeof focus.focused !== 'boolean') return;
    if (focus.focused && (typeof focus.value !== 'string' ||
        !Number.isSafeInteger(focus.length) || focus.length < 0)) return;
    rich = true;
    if (focus.focused) {
      widget = focus.widget; active = ++serial;
      publish({ id:active, focused:true, source:'modlab-textedit', value:focus.value, length:focus.length });
    } else if (widget === focus.widget && active !== null) {
      publish({ id:active, focused:false, source:'modlab-textedit', value:null });
      widget = null; active = null;
    }
  });
  return {
    setAvailable(value) {
      available = !!value;
      if (!available) { rich = false; widget = null; }
      if (!available && active !== null) {
        publish({ id:active, focused:false, source:'sdl-key-repeat-hint', value:null });
        active = null;
      }
    },
    observation:() => ({ focusHint:observed ? 'observed' : 'not-observed', widgetIdentity:rich ? 'modlab' : 'unavailable', textValue:rich ? 'on-focus' : 'unavailable' })
  };
}
