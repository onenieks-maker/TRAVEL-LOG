import { Component, type ErrorInfo, type ReactNode } from 'react';
import { HashRouter, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';
import WorldPage from './pages/WorldPage';
import TimelinePage from './pages/TimelinePage';
import AlbumsPage from './pages/AlbumsPage';
import TripDetailPage from './pages/TripDetailPage';
import ImportPage from './pages/ImportPage';
import DiscoveryPage from './pages/DiscoveryPage';
import StoryPage from './pages/StoryPage';
import ExpensePage from './pages/ExpensePage';
import StatsPage from './pages/StatsPage';
import PassportPage from './pages/PassportPage';
import NextJourneyPage from './pages/NextJourneyPage';
import BackupPage from './pages/BackupPage';
import PhotoBookPage from './pages/PhotoBookPage';
import { SettingsProvider } from './settings';
import { ToastProvider } from './components/ui';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('T-Log render error', error, info);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 40, maxWidth: 620, margin: '40px auto', background: '#fff', borderRadius: 24, border: '1px solid #fecdd3' }}>
          <div className="eyebrow coral">ERROR</div>
          <h1 style={{ fontFamily: 'var(--serif)', fontSize: 28, margin: '8px 0 12px' }}>화면을 표시하는 중 문제가 발생했습니다</h1>
          <p style={{ color: 'var(--ink-2)', fontSize: 14 }}>{this.state.error.message}</p>
          <button className="btn btn-primary mt-16" onClick={() => window.location.reload()}>
            새로고침
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function NotFound() {
  return (
    <div className="page">
      <div className="empty">
        <div className="em-ico">🧭</div>
        <div className="em-title">페이지를 찾을 수 없습니다</div>
        <div className="em-sub">주소가 바뀌었거나 존재하지 않는 페이지입니다.</div>
        <a href="#/" className="btn btn-primary">
          HOME으로 돌아가기
        </a>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SettingsProvider>
        <ToastProvider>
          <HashRouter>
            <Routes>
              <Route path="/trips/:id/book" element={<PhotoBookPage />} />
              <Route element={<Layout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/world" element={<WorldPage />} />
                <Route path="/timeline" element={<TimelinePage />} />
                <Route path="/trips" element={<AlbumsPage />} />
                <Route path="/trips/:id" element={<TripDetailPage />} />
                <Route path="/import" element={<ImportPage />} />
                <Route path="/discovery" element={<DiscoveryPage />} />
                <Route path="/story" element={<StoryPage />} />
                <Route path="/expenses" element={<ExpensePage />} />
                <Route path="/stats" element={<StatsPage />} />
                <Route path="/passport" element={<PassportPage />} />
                <Route path="/next" element={<NextJourneyPage />} />
                <Route path="/backup" element={<BackupPage />} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
          </HashRouter>
        </ToastProvider>
      </SettingsProvider>
    </ErrorBoundary>
  );
}
