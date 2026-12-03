/** Renderer bundle, loaded on demand by the SDK loader. */
import { renderWidget } from "../src/lib/widget/renderer";

(window as unknown as { __SIGNAL_RENDER__: typeof renderWidget }).__SIGNAL_RENDER__ = renderWidget;
