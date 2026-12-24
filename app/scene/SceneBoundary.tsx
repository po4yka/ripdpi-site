import { Component, type ReactNode } from "react";

/**
 * Keeps a failure of the 3D scene inside the scene: a chunk that does not load, or a WebGL context that the browser
 * refuses. Without it the error reaches the router, which replaces the whole page. It has no three.js import, so the
 * prerender may load it.
 */
export class SceneBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFail();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
