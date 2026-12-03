/**
 * Static base stylesheet injected into each widget's shadow root. Dynamic
 * values (theme colors, fonts) arrive via CSS custom properties set with
 * CSSOM from validated spec values — never by string-concatenating CSS.
 */
export const BASE_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.sg-root { font-family: var(--sg-font); color: var(--sg-text); font-size: 15px; line-height: 1.5; -webkit-font-smoothing: antialiased; text-align: left; }
.sg-overlay { position: fixed; inset: 0; z-index: 2147483000; display: flex; align-items: center; justify-content: center; padding: 16px; }
.sg-backdrop { position: absolute; inset: 0; }
.sg-panel { position: relative; width: 100%; background: var(--sg-bg); color: var(--sg-text); overflow: hidden; }
.sg-scroll { max-height: calc(100vh - 32px); overflow-y: auto; }
.sg-fixed { position: fixed; z-index: 2147483000; }
.sg-pos-bottom-right { right: 20px; bottom: 20px; }
.sg-pos-bottom-left { left: 20px; bottom: 20px; }
.sg-pos-top { left: 0; right: 0; top: 0; }
.sg-pos-bottom { left: 0; right: 0; bottom: 0; }
.sg-bar { width: 100% !important; max-width: none !important; }
.sg-inline { position: relative; margin: 0 auto; }
.sg-page { position: relative; margin: 0 auto; }
.sg-fullscreen .sg-panel { height: 100%; max-width: none !important; display: flex; align-items: center; justify-content: center; }
.sg-fullscreen { padding: 0 !important; }
.sg-step { display: flex; flex-direction: column; gap: 12px; }
.sg-row { display: flex; flex-direction: row; gap: 12px; }
.sg-col, .sg-container { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.sg-row > .sg-field, .sg-row > .sg-col { flex: 1 1 0; min-width: 0; }
.sg-h { margin: 0; font-family: var(--sg-heading-font); font-weight: 650; line-height: 1.2; letter-spacing: -0.01em; color: inherit; }
.sg-h1 { font-size: 30px; } .sg-h2 { font-size: 24px; } .sg-h3 { font-size: 18px; }
.sg-text { margin: 0; color: var(--sg-muted); white-space: pre-line; }
.sg-badge { display: inline-flex; align-self: flex-start; align-items: center; font-size: 12px; font-weight: 600; }
.sg-img { display: block; width: 100%; max-width: 100%; height: auto; }
.sg-logo { display: block; width: auto; max-width: 160px; height: 28px; object-fit: contain; align-self: flex-start; }
.sg-divider { border: 0; border-top: 1px solid var(--sg-border); margin: 4px 0; width: 100%; }
.sg-field { display: flex; flex-direction: column; gap: 6px; }
.sg-label { font-size: 13px; font-weight: 550; color: inherit; }
.sg-input, .sg-select { width: 100%; font: inherit; font-size: 15px; color: var(--sg-text); background: var(--sg-input-bg); border: 1px solid var(--sg-border); border-radius: var(--sg-radius-input); padding: 11px 13px; outline: none; transition: border-color .15s, box-shadow .15s; min-height: 44px; }
.sg-input::placeholder { color: var(--sg-muted); opacity: .8; }
.sg-input:focus, .sg-select:focus { border-color: var(--sg-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--sg-primary) 22%, transparent); }
.sg-input[aria-invalid="true"] { border-color: #d93025; }
.sg-btn { appearance: none; font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; border: 1px solid transparent; border-radius: var(--sg-radius-btn); padding: 12px 18px; min-height: 44px; line-height: 1.2; display: inline-flex; align-items: center; justify-content: center; gap: 8px; transition: filter .15s, opacity .15s, background .15s; text-decoration: none; }
.sg-btn:hover { filter: brightness(0.94); }
.sg-btn:focus-visible, .sg-close:focus-visible, .sg-check input:focus-visible, .sg-launcher:focus-visible { outline: 2px solid var(--sg-primary); outline-offset: 2px; }
.sg-btn[disabled] { opacity: .6; cursor: progress; }
.sg-btn-primary { background: var(--sg-primary); color: var(--sg-primary-text); }
.sg-btn-secondary { background: transparent; color: inherit; border-color: var(--sg-border); }
.sg-btn-ghost { background: transparent; color: var(--sg-muted); padding: 8px; min-height: 36px; font-weight: 500; }
.sg-check { display: flex; gap: 10px; align-items: flex-start; font-size: 13px; line-height: 1.45; color: inherit; cursor: pointer; }
.sg-check input { width: 18px; height: 18px; margin: 1px 0 0; flex: 0 0 auto; accent-color: var(--sg-primary); cursor: pointer; }
.sg-disclosure { font-size: 11.5px; line-height: 1.5; color: var(--sg-muted); margin: 0; }
.sg-disclosure a { color: inherit; text-decoration: underline; }
.sg-close { position: absolute; top: 10px; right: 10px; width: 32px; height: 32px; border-radius: 999px; border: 0; background: transparent; color: inherit; opacity: .65; cursor: pointer; font-size: 20px; line-height: 1; display: flex; align-items: center; justify-content: center; z-index: 2; }
.sg-close:hover { opacity: 1; background: color-mix(in srgb, currentColor 10%, transparent); }
.sg-error { color: #d93025; font-size: 12.5px; margin: 0; }
.sg-form-error { color: #d93025; font-size: 13px; margin: 0; }
.sg-progress { display: flex; gap: 6px; }
.sg-progress span { height: 4px; flex: 1; border-radius: 99px; background: var(--sg-border); }
.sg-progress span.on { background: var(--sg-primary); }
.sg-countdown { display: flex; gap: 10px; }
.sg-countdown div { display: flex; flex-direction: column; align-items: center; min-width: 52px; padding: 8px; border: 1px solid var(--sg-border); border-radius: 8px; }
.sg-countdown b { font-size: 20px; font-variant-numeric: tabular-nums; }
.sg-countdown small { font-size: 11px; color: var(--sg-muted); text-transform: uppercase; letter-spacing: .06em; }
.sg-launcher { appearance: none; border: 0; cursor: pointer; font: inherit; font-weight: 600; font-size: 14px; padding: 12px 18px; border-radius: 999px; background: var(--sg-primary); color: var(--sg-primary-text); box-shadow: 0 8px 24px rgba(0,0,0,.18); }
.sg-hp { position: absolute !important; left: -10000px !important; width: 1px; height: 1px; overflow: hidden; }
.sg-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@keyframes sg-fade { from { opacity: 0 } to { opacity: 1 } }
@keyframes sg-up { from { opacity: 0; transform: translateY(16px) } to { opacity: 1; transform: none } }
@keyframes sg-scale { from { opacity: 0; transform: scale(.96) } to { opacity: 1; transform: none } }
.sg-anim-fade { animation: sg-fade .22s ease-out both; }
.sg-anim-slide-up { animation: sg-up .28s cubic-bezier(.2,.8,.2,1) both; }
.sg-anim-scale { animation: sg-scale .22s cubic-bezier(.2,.8,.2,1) both; }
@media (prefers-reduced-motion: reduce) { .sg-anim-fade, .sg-anim-slide-up, .sg-anim-scale { animation: none; } }
`;

export const SHADOWS: Record<string, string> = {
  none: "none",
  sm: "0 1px 2px rgba(0,0,0,.06), 0 1px 3px rgba(0,0,0,.08)",
  md: "0 4px 12px rgba(0,0,0,.08), 0 2px 4px rgba(0,0,0,.06)",
  lg: "0 12px 32px rgba(0,0,0,.12), 0 4px 8px rgba(0,0,0,.06)",
  xl: "0 24px 64px rgba(0,0,0,.18), 0 8px 16px rgba(0,0,0,.08)",
};
