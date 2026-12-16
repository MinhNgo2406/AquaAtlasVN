import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { apiRequest } from './api.js';
import CareSection from './components/CareSection.jsx';
import CustomerWorkspace from './components/CustomerWorkspace.jsx';
const AdminDashboard = lazy(() => import('./components/AdminDashboard.jsx'));
const AuthPage = lazy(() => import('./components/AuthPage.jsx'));
import FishDetailPage from './components/FishDetailPage.jsx';
import HealthAndShops from './components/HealthAndShops.jsx';
import HeroSection from './components/HeroSection.jsx';
import QuickSearch from './components/QuickSearch.jsx';
import RevealOnScroll from './components/RevealOnScroll.jsx';
import SiteFooter from './components/SiteFooter.jsx';
import SiteHeader from './components/SiteHeader.jsx';
import SpeciesSection from './components/SpeciesSection.jsx';
import TankFinder from './components/TankFinder.jsx';
import { fitsTank, matchesFish, suggestFish } from './utils/catalog.js';
import fishList from './data/fish.js';
import shopList from './data/shops.js';

function fishIdFromUrl() {
  const routeId = window.location.pathname.match(/^\/fish\/([a-z0-9-]+)\/?$/)?.[1];
  return routeId || new URLSearchParams(window.location.search).get('fish');
}

export default function App() {
  const [themeMode, setThemeMode] = useState(() => {
    try { return localStorage.getItem('aqua-atlas-theme') || 'light'; } catch { return 'light'; }
  });
  const [fish, setFish] = useState(loadFish);
  const [requestedFish, setRequestedFish] = useState(null);
  const [shops, setShops] = useState(shopList);
  const [apiReady, setApiReady] = useState(false);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [family, setFamily] = useState('all');
  const [level, setLevel] = useState('all');
  const [tankSize, setTankSize] = useState('all');
  const [temperament, setTemperament] = useState('all');
  const [compatibility, setCompatibility] = useState('all');
  const [showAllFish, setShowAllFish] = useState(false);
  const returnPosition = useRef(null);
  const [compareIds, setCompareIds] = useState([]);
  const [activeFishId, setActiveFishId] = useState(fishIdFromUrl);
  const [tankSelection, setTankSelection] = useState({ version: 0, tank: null });
  const [isAdminPage, setIsAdminPage] = useState(() => new URLSearchParams(window.location.search).get('admin') === '1');
  const [isAuthPage, setIsAuthPage] = useState(() => new URLSearchParams(window.location.search).get('auth') === '1');
  const [user, setUser] = useState(null);
  const [favorites, setFavorites] = useState([]);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [favoriteNotice, setFavoriteNotice] = useState('');
  const favoriteRequests = useRef(new Map());
  const [pendingFavorites, setPendingFavorites] = useState([]);
  const [showFavorites, setShowFavorites] = useState(false);
  const activeFish = fish.find((item) => item.id === activeFishId);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeMode === 'dark' ? '#101b19' : '#f5f8f4');
    try { localStorage.setItem('aqua-atlas-theme', themeMode); } catch { /* The selected theme still applies for this page view. */ }
  }, [themeMode]);

  function toggleTheme() {
    setThemeMode((mode) => mode === 'dark' ? 'light' : 'dark');
  }

  useEffect(() => {
    let active = true;
    apiRequest('/api/fish')
      .then((items) => {
        if (active && Array.isArray(items)) setFish(items);
      })
      .catch(() => {
        if (active) setFish(loadFish());
      })
      .finally(() => {
        if (active) setApiReady(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest('/api/shops')
      .then((items) => { if (active && Array.isArray(items)) setShops(items); })
      .catch(() => { if (active) setShops(shopList); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    apiRequest('/api/auth/me')
      .then(async ({ user: savedUser }) => {
        if (!active) return;
        setUser(savedUser);
        if (savedUser.role !== 'customer') return;

        try {
          const { fishIds } = await apiRequest('/api/favorites');
          if (!active) return;
          const migrated = await migrateFavorites(savedUser, fishIds);
          if (active) setFavorites(migrated);
        } catch {
          if (active) setFavorites(loadFavorites(savedUser));
        }
      })
      .catch(() => {})
      .finally(() => { if (active) setSessionLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!apiReady || user?.role !== 'admin' || localStorage.getItem('aqua-atlas-fish-migrated')) return;
    const savedFish = localStorage.getItem('aqua-atlas-fish');
    if (!savedFish) return;

    let legacyFish;
    try {
      legacyFish = JSON.parse(savedFish);
    } catch {
      return;
    }
    if (!Array.isArray(legacyFish) || !legacyFish.length) return;

    apiRequest('/api/admin/fish/import', {
      method: 'PUT',
      body: JSON.stringify({ fish: legacyFish.map(mergeFishDefaults) }),
    })
      .then(() => apiRequest('/api/fish'))
      .then((items) => {
        setFish(items);
        localStorage.setItem('aqua-atlas-fish-migrated', 'true');
      })
      .catch((error) => console.error('Chưa chuyển được dữ liệu cá cũ lên máy chủ:', error));
  }, [apiReady, user]);

  useEffect(() => {
    function syncFishFromUrl() {
      const params = new URLSearchParams(window.location.search);
      const fishId = fishIdFromUrl();
      if (!fishId && !params.has('auth') && !params.has('admin') && returnPosition.current) {
        restoreCatalogPosition();
      }
      setActiveFishId(fishId);
      setIsAdminPage(params.get('admin') === '1');
      setIsAuthPage(params.get('auth') === '1');
    }

    window.addEventListener('popstate', syncFishFromUrl);
    return () => window.removeEventListener('popstate', syncFishFromUrl);
  }, []);

  useEffect(() => {
    document.title = isAdminPage && user?.role === 'admin'
      ? 'Quản trị — AquaAtlas Vietnam'
      : isAuthPage || (isAdminPage && user?.role !== 'admin')
      ? 'Đăng nhập — AquaAtlas Vietnam'
      : activeFish
      ? `${activeFish.name} — AquaAtlas Vietnam`
      : 'AquaAtlas Vietnam — Cẩm nang cá cảnh';
  }, [activeFish, isAdminPage, isAuthPage, user]);

  const visibleFish = fish.filter((item) => {
    const matchesName = matchesFish(item, query);
    const matchesGroup = group === 'all' || item.group === group;
    const matchesFamily = family === 'all' || item.family === family;
    const matchesLevel = level === 'all' || item.level === level;
    const matchesTank = tankSize === 'all' || fitsTank(item, Number(tankSize));
    const matchesTemperament = temperament === 'all' || item.temperament === temperament;
    const matchesCompatibility = compatibility === 'all' || item.compatibilityGroup === compatibility;
    const matchesFavorite = !showFavorites || favorites.includes(item.id);
    return matchesName && matchesGroup && matchesFamily && matchesLevel && matchesTank && matchesTemperament && matchesCompatibility && matchesFavorite;
  });

  function clearSession() {
    setTankSelection(({ version }) => ({ version: version + 1, tank: null }));
    setUser(null);
    favoriteRequests.current.clear();
    setPendingFavorites([]);
    setFavoriteNotice('');
    setFavorites([]);
    setShowFavorites(false);
  }

  function clearFilters() {
    setQuery('');
    setShowAllFish(false);
    setShowFavorites(false);
    [setGroup, setFamily, setLevel, setTankSize, setTemperament, setCompatibility]
      .forEach((setFilter) => setFilter('all'));
  }

  function restoreCatalogPosition() {
    const position = returnPosition.current;
    returnPosition.current = null;
    requestAnimationFrame(() => {
      const card = position && document.getElementById(position.elementId);
      if (card) {
        card.scrollIntoView({ block: 'center' });
        card.focus({ preventScroll: true });
      } else if (position) {
        window.scrollTo(0, position.scrollY);
      } else {
        document.getElementById('species')?.scrollIntoView();
      }
    });
  }

  function backToCatalog() {
    if (returnPosition.current) {
      window.history.back();
      return;
    }
    window.history.replaceState({}, '', '/#species');
    setActiveFishId(null);
    restoreCatalogPosition();
  }

  function openFish(fish, triggerId = `fish-card-${fish.id}`) {
    returnPosition.current = {
      scrollY: window.scrollY,
      elementId: triggerId,
    };
    window.history.pushState({}, '', `/fish/${encodeURIComponent(fish.id)}/`);
    setActiveFishId(fish.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function findFishShops(item) {
    setRequestedFish(item);
    window.history.pushState({}, '', '/#shops');
    setActiveFishId(null);
    requestAnimationFrame(() => document.getElementById('shops')?.scrollIntoView());
  }

  function goHome() {
    returnPosition.current = null;
    window.history.pushState({}, '', '/');
    setActiveFishId(null);
    setIsAdminPage(false);
    setIsAuthPage(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showLogin() {
    window.history.pushState({}, '', '/?auth=1');
    setActiveFishId(null);
    setIsAdminPage(false);
    setIsAuthPage(true);
  }

  async function finishLogin(nextUser) {
    setUser(nextUser);
    const adminLogin = nextUser.role === 'admin';
    let nextFavorites = [];
    if (!adminLogin) {
      try {
        nextFavorites = (await apiRequest('/api/favorites')).fishIds;
        nextFavorites = await migrateFavorites(nextUser, nextFavorites);
      } catch {
        nextFavorites = loadFavorites(nextUser);
      }
    }
    const pendingFishId = sessionStorage.getItem('aqua-atlas-pending-favorite');
    if (nextUser.role === 'customer' && pendingFishId && !nextFavorites.includes(pendingFishId)) {
      nextFavorites = [...nextFavorites, pendingFishId];
      try {
        await apiRequest(`/api/favorites/${encodeURIComponent(pendingFishId)}`, { method: 'PUT' });
      } catch {
        nextFavorites = nextFavorites.filter((id) => id !== pendingFishId);
        setFavoriteNotice('Chưa lưu được cá yêu thích. Hãy thử lại.');
      }
    }
    sessionStorage.removeItem('aqua-atlas-pending-favorite');
    setFavorites(nextFavorites);
    setShowFavorites(false);
    window.history.pushState({}, '', adminLogin ? '/?admin=1' : '/');
    setIsAdminPage(adminLogin);
    setIsAuthPage(false);
    setActiveFishId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function logout() {
    try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch { /* Clear the local view even if the server is unreachable. */ }
    clearSession();
    showLogin();
  }

  async function toggleFavorite(id) {
    if (user?.role !== 'customer') {
      sessionStorage.setItem('aqua-atlas-pending-favorite', id);
      showLogin();
      return;
    }
    if (favoriteRequests.current.has(id)) return;
    const request = apiRequest(`/api/favorites/${encodeURIComponent(id)}`, {
      method: favorites.includes(id) ? 'DELETE' : 'PUT',
    });
    favoriteRequests.current.set(id, request);
    setPendingFavorites((current) => [...current, id]);
    setFavoriteNotice('');

    try {
      const { saved } = await request;
      if (favoriteRequests.current.get(id) !== request) return;
      setFavorites((current) => saved ? [...new Set([...current, id])] : current.filter((item) => item !== id));
    } catch {
      if (favoriteRequests.current.get(id) === request) setFavoriteNotice('Chưa lưu được cá yêu thích. Hãy thử lại.');
    } finally {
      if (favoriteRequests.current.get(id) === request) {
        favoriteRequests.current.delete(id);
        setPendingFavorites((current) => current.filter((item) => item !== id));
      }
    }
  }

  function toggleFavoritesView() {
    setShowAllFish(false);
    setQuery('');
    setGroup('all');
    setFamily('all');
    setLevel('all');
    setTankSize('all');
    setTemperament('all');
    setCompatibility('all');
    setShowFavorites((current) => !current);
  }

  async function saveFish(updatedFish) {
    const { fish: savedFish } = await apiRequest('/api/admin/fish', {
      method: 'PUT',
      body: JSON.stringify(updatedFish),
    });
    setFish((current) => current.some((item) => item.id === savedFish.id)
      ? current.map((item) => item.id === savedFish.id ? savedFish : item)
      : [...current, savedFish]);
  }

  async function deleteFish(id) {
    await apiRequest(`/api/admin/fish/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setFish((current) => current.filter((item) => item.id !== id));
  }

  async function saveShop(shop) {
    const { shop: savedShop } = await apiRequest('/api/admin/shops', {
      method: 'PUT',
      body: JSON.stringify(shop),
    });
    setShops((current) => (current.some((item) => item.id === savedShop.id)
      ? current.map((item) => item.id === savedShop.id ? savedShop : item)
      : [...current, savedShop]).filter((item) => item.isActive !== false));
    return savedShop;
  }

  async function setShopActive(id, isActive) {
    const { shop: updatedShop } = await apiRequest(`/api/admin/shops/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    });
    setShops((current) => current.map((item) => item.id === id ? updatedShop : item).filter((item) => item.isActive !== false));
  }

  if (isAuthPage || (isAdminPage && user?.role !== 'admin')) {
    return (
      <Suspense fallback={<div className="app-loading" role="status">Đang tải trang đăng nhập…</div>}>
        <AuthPage themeMode={themeMode} onToggleTheme={toggleTheme} onSuccess={finishLogin} onPasswordReset={clearSession} onExit={goHome} />
      </Suspense>
    );
  }

  if (isAdminPage && user?.role === 'admin') {
    return (
      <Suspense fallback={<div className="app-loading" role="status">Đang tải dashboard…</div>}>
        <AdminDashboard
          themeMode={themeMode}
          onToggleTheme={toggleTheme}
          fish={fish}
          shops={shops}
          onSaveFish={saveFish}
          onDeleteFish={deleteFish}
          onSaveShop={saveShop}
          onSetShopActive={setShopActive}
          onExit={goHome}
          onLogout={logout}
          user={user}
        />
      </Suspense>
    );
  }

  return (
    <>
      <SiteHeader compact={Boolean(activeFishId)} themeMode={themeMode} onToggleTheme={toggleTheme} onHome={goHome} onBack={backToCatalog} user={user} onLogin={showLogin} onLogout={logout} />
      {activeFishId && (
        <main>{activeFish ? <FishDetailPage fish={activeFish} onBack={backToCatalog} onFindShops={findFishShops} user={user} /> : (
          <section className="section">
            <h1>{apiReady ? 'Không tìm thấy hồ sơ cá' : 'Đang tải hồ sơ cá…'}</h1>
            {apiReady && <button className="admin-secondary" onClick={backToCatalog}>Về danh mục cá</button>}
          </section>
        )}</main>
      )}
        <main hidden={Boolean(activeFishId)}>
          <HeroSection />
          <TankFinder key={tankSelection.version} fish={fish} onSelectFish={openFish} savedTank={tankSelection.tank} />
          <QuickSearch
            query={query}
            group={group}
            family={family}
            level={level}
            tankSize={tankSize}
            temperament={temperament}
            compatibility={compatibility}
            onQueryChange={(value) => { setQuery(value); setShowAllFish(false); }}
            onGroupChange={setGroup}
            onFamilyChange={setFamily}
            onLevelChange={setLevel}
            onTankSizeChange={setTankSize}
            onTemperamentChange={setTemperament}
            onCompatibilityChange={setCompatibility}
          />
          <RevealOnScroll>
          <SpeciesSection
            fish={visibleFish}
            showAllFish={showAllFish}
            onToggleShowAll={() => setShowAllFish((current) => !current)}
            onClearFilters={clearFilters}
            suggestions={visibleFish.length ? [] : suggestFish(fish, query)}
            onSuggestion={(name) => { clearFilters(); setQuery(name); }}
            user={user}
            favorites={favorites}
            sessionLoading={sessionLoading}
            pendingFavorites={pendingFavorites}
            favoriteNotice={favoriteNotice}
            showFavorites={showFavorites}
            compareIds={compareIds}
            allFish={fish}
            onToggleCompare={(id) => setCompareIds((current) => current.includes(id)
              ? current.filter((item) => item !== id)
              : current.length < 3 ? [...current, id] : current)}
            onClearCompare={() => setCompareIds([])}
            onSelectFish={openFish}
            onToggleFavorite={toggleFavorite}
            onToggleFavoriteView={toggleFavoritesView}
          />
          </RevealOnScroll>
          <RevealOnScroll><CustomerWorkspace fish={fish} user={user} onUseTank={(tank) => setTankSelection(({ version }) => ({
            tank, version: version + 1,
          }))} /></RevealOnScroll>
          <RevealOnScroll><CareSection /></RevealOnScroll>
          <RevealOnScroll><HealthAndShops user={user} shops={shops} requestedFish={requestedFish} /></RevealOnScroll>
        </main>
      <SiteFooter onDetail={Boolean(activeFishId)} />
    </>
  );
}

function loadFish() {
  try {
    const savedFish = JSON.parse(localStorage.getItem('aqua-atlas-fish'));
    return Array.isArray(savedFish) ? savedFish.map(mergeFishDefaults) : fishList;
  } catch {
    return fishList;
  }
}

const previousFishImages = {
  guppy: 'https://images.unsplash.com/photo-1534043464124-3be32fe000c9?auto=format&fit=crop&w=900&q=85',
};

function mergeFishDefaults(savedItem) {
  const defaultFish = fishList.find((item) => item.id === savedItem?.id);
  if (!defaultFish) return savedItem;
  return {
    ...defaultFish,
    ...savedItem,
    image: savedItem.image === previousFishImages[savedItem.id] ? defaultFish.image : savedItem.image,
  };
}

async function saveRemoteFavorites(fishIds) {
  const { fishIds: savedIds } = await apiRequest('/api/favorites', {
    method: 'PUT',
    body: JSON.stringify({ fishIds }),
  });
  return savedIds;
}

async function migrateFavorites(user, serverFavorites) {
  const local = loadFavorites(user);
  if (!local.length) return serverFavorites;
  const favorites = serverFavorites.length ? serverFavorites : await saveRemoteFavorites(local);
  try { localStorage.removeItem(favoritesKey(user)); } catch { /* Storage may be unavailable. */ }
  return favorites;
}

function loadFavorites(user) {
  if (user?.role !== 'customer') return [];
  try {
    const saved = JSON.parse(localStorage.getItem(favoritesKey(user)));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function favoritesKey(user) {
  return `aqua-atlas-favorites:${user.email}`;
}
