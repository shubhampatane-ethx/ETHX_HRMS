// Catches a page that fails while drawing, so the menu and the rest of the app keep working. Moving to another page
// (or pressing Try Again) clears it.
import { Component } from "react";
import { useLocation } from "react-router-dom";
import { AlertTriangle, RotateCcw } from "lucide-react";

class Boundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("Page failed to load:", error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto my-10 max-w-lg rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-center shadow-sm">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-surface-2)] text-[var(--color-red-hover)]">
          <AlertTriangle size={20} />
        </div>
        <h2 className="text-[15px] font-semibold text-[var(--color-text)]">This Page Couldn't Load</h2>
        <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">Something went wrong while showing this page. Try again, or open another page from the menu. If it keeps happening, let your administrator know.</p>
        <button type="button" onClick={() => this.setState({ error: null })} className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--color-text)] transition-colors hover:bg-[var(--color-surface-2)]">
          <RotateCcw size={14} /> Try Again
        </button>
      </div>
    );
  }
}

export function PageBoundary({ children }) {
  const { pathname } = useLocation();
  return <Boundary key={pathname}>{children}</Boundary>;
}
