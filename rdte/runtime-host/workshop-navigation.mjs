/* SPDX-License-Identifier: GPL-3.0-or-later */
export function revealWorkshopTarget(document, disclosureId, targetId) {
  if (disclosureId) {
    const disclosure = document.getElementById(disclosureId);
    if (!disclosure) throw new Error(`Missing workshop disclosure: ${disclosureId}`);
    disclosure.open = true;
  }
  const target = document.getElementById(targetId);
  if (!target) throw new Error(`Missing workshop target: ${targetId}`);
  target.scrollIntoView?.({ block: 'center' });
  target.focus?.();
  return target;
}
