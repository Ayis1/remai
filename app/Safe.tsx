// When a part of the window cannot be drawn, React takes everything away. So the rest is kept, and it says what happened.
import { Component, type ReactNode } from 'react';
import { EmptyState } from './components';
import { remai } from './state/api';

/** small: one reply. Otherwise the whole window. again: a new value tries once more. */
export class Safe extends Component<{ children: ReactNode; small?: boolean; again?: unknown }, { broke: boolean }> {
  state = { broke: false };
  static getDerivedStateFromError() { return { broke: true }; }
  componentDidCatch(e: Error, info: { componentStack?: string | null }) { remai.broke(`${e.stack || e.message}\n${info.componentStack || ''}`.slice(0, 4000)); }
  componentDidUpdate(was: { again?: unknown }) { if (this.state.broke && was.again !== this.props.again) this.setState({ broke: false }); }
  render() {
    if (!this.state.broke) return this.props.children;
    if (this.props.small) return <div className="reply"><div className="note bad">This reply cannot be shown. It is saved, and RemAI wrote down what went wrong.</div></div>;
    return <EmptyState pic="retry" name="RemAI could not draw this" actions={[['Load it again', 'retry', () => location.reload()]]}>Your chats are saved, and what is being written goes on.</EmptyState>;
  }
}
