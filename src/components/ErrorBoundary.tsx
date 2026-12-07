import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Erro inesperado ao renderizar a aplicação.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('App ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E4E6EB] rounded-xl p-8">
            <h1 className="font-display text-2xl font-semibold text-[#111318] mb-2">
              Algo saiu do esperado
            </h1>
            <p className="text-sm text-[#525866] mb-6 leading-relaxed">
              Ocorreu um erro ao carregar os dados. Você pode recarregar a página para tentar novamente.
            </p>
            <div className="bg-[#F8F9FA] border border-[#E4E6EB] rounded-lg p-3 mb-6 text-xs font-mono text-[#525866] break-all max-h-36 overflow-auto">
              {this.state.message}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 text-sm font-medium text-white bg-[#111318] rounded-lg hover:bg-[#272B36] transition-colors"
            >
              Recarregar aplicação
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
