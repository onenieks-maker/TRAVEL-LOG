import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Icon } from './Icon';
import { useBackLayer } from '../lib/backLayer';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  end?: boolean;
}

const SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: 'JOURNEY',
    items: [
      { to: '/', label: 'HOME', icon: 'home', end: true },
      { to: '/world', label: 'MY WORLD', icon: 'globe' },
      { to: '/timeline', label: 'MY TIMELINE', icon: 'clock' },
      { to: '/trips', label: 'TRIP ALBUM', icon: 'image' },
      { to: '/next', label: 'NEXT JOURNEY', icon: 'plane' },
    ],
  },
  {
    label: 'ARCHIVE',
    items: [
      { to: '/import', label: 'PHOTO IMPORT', icon: 'upload' },
      { to: '/discovery', label: 'AUTO DISCOVERY', icon: 'compass' },
      { to: '/story', label: 'AI TRAVEL STORY', icon: 'sparkles' },
    ],
  },
  {
    label: 'INSIGHT',
    items: [
      { to: '/expenses', label: 'EXPENSE', icon: 'wallet' },
      { to: '/stats', label: 'STATS', icon: 'chart' },
      { to: '/passport', label: 'PASSPORT', icon: 'book' },
    ],
  },
  {
    label: 'DATA',
    items: [{ to: '/backup', label: 'BACKUP & SETTINGS', icon: 'download' }],
  },
];

function BrandBlock({ onClick }: { onClick: () => void }) {
  return (
    <div className="brand" onClick={onClick} role="button" tabIndex={0} aria-label="T-Log 홈">
      <div className="brand-mark">T</div>
      <div className="brand-text">
        <div className="brand-name">T-Log</div>
        <div className="brand-sub">Every Journey Becomes a Story</div>
      </div>
    </div>
  );
}

function NavList({ onNav }: { onNav?: () => void }) {
  return (
    <>
      {SECTIONS.map((sec) => (
        <div key={sec.label}>
          <div className="side-section-label">{sec.label}</div>
          {sec.items.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end} className={({ isActive }) => `side-link ${isActive ? 'active' : ''}`} onClick={onNav}>
              <Icon name={it.icon} />
              <span>{it.label}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </>
  );
}

export default function Layout() {
  const [drawer, setDrawer] = useState(false);
  useBackLayer(drawer, () => setDrawer(false));
  const navigate = useNavigate();
  const location = useLocation();

  /* [뒤로가기 통일] 상부 왼쪽 브랜드 버튼: 하위 화면에서는 직전 화면으로 뒤로(history.back),
     홈(루트)이거나 직전 앱 화면이 없을 때만 홈으로 이동. */
  const goBackOrHome = () => {
    if (location.pathname !== '/' && location.key !== 'default') navigate(-1);
    else navigate('/');
  };

  useEffect(() => {
    window.scrollTo(0, 0);
    setDrawer(false);
  }, [location.pathname]);

  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [drawer]);

  const renderBottom = (to: string, label: string, icon: string, end?: boolean): ReactNode => (
    <NavLink to={to} end={end} className={({ isActive }) => `bn-item ${isActive ? 'active' : ''}`}>
      <Icon name={icon} />
      <span>{label}</span>
    </NavLink>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="주요 메뉴">
        <BrandBlock onClick={goBackOrHome} />
        <nav className="side-nav">
          <NavList />
        </nav>
        <div className="side-foot">
          <div className="tagline">Every Journey Becomes a Story</div>
          <div className="mt-8">Local-first 여행 아카이브 · 데이터는 이 기기에만</div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <BrandBlock onClick={goBackOrHome} />
          <button className="icon-btn" aria-label="메뉴 열기" onClick={() => setDrawer(true)} data-testid="menu-open">
            <Icon name="menu" />
          </button>
        </header>
        <Outlet />
      </div>

      <nav className="bottom-nav" aria-label="하단 메뉴">
        <div className="bottom-nav-inner">
          {renderBottom('/', 'HOME', 'home', true)}
          {renderBottom('/world', 'WORLD', 'globe')}
          <NavLink to="/import" className="bn-fab" aria-label="사진 가져오기">
            <Icon name="plus" />
          </NavLink>
          {renderBottom('/trips', 'ALBUM', 'image')}
          <button className="bn-item" onClick={() => setDrawer(true)} aria-label="전체 메뉴" data-testid="menu-open-bottom">
            <Icon name="menu" />
            <span>더보기</span>
          </button>
        </div>
      </nav>

      {drawer && (
        <>
          <div className="drawer-overlay" onClick={() => setDrawer(false)} />
          <aside className="drawer" aria-label="전체 메뉴">
            <div className="drawer-head">
              <BrandBlock onClick={() => setDrawer(false)} />
              <button className="modal-close" onClick={() => setDrawer(false)} aria-label="메뉴 닫기">
                <Icon name="close" />
              </button>
            </div>
            <nav className="side-nav">
              <NavList onNav={() => setDrawer(false)} />
            </nav>
            <div className="side-foot">
              <div className="tagline">Every Journey Becomes a Story</div>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
