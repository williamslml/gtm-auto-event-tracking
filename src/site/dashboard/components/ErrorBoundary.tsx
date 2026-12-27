// Un fallo al pintar una vista no se lleva por delante el resto del dashboard.
import { Component, type ReactNode } from 'react';
import { Failure } from './ui.tsx';

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <Failure
        title="No se pudo mostrar esta parte"
        text="Vuelva a intentarlo. Si sigue igual, pruebe con otra sección del menú."
        onRetry={() => location.reload()}
      />
    );
  }
}
