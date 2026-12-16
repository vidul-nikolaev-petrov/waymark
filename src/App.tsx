import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  BookMarked,
  Compass,
  Hash,
  Info,
  LocateFixed,
  LogIn,
  LogOut,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pin,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LocationCard } from './components/LocationCard';
import { LocationDetailDrawer } from './components/LocationDetailDrawer';
import { MapViewport } from './components/MapViewport';
import { NavigationPanel } from './components/NavigationPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SaveLocationModal } from './components/SaveLocationModal';
import { useGeolocation } from './hooks/useGeolocation';
import { useLocations } from './hooks/useLocations';
import { reverseGeocode } from './services/geocode';
import {
  formatCoordinates,
  formatDistance,
  calculateHaversineMeters,
  type ActiveRouteSummary,
  type LatLng,
  type SavedLocation,
  type TravelModeOption,
} from './types/location';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

type WorkspaceTab = 'history' | 'pinned' | 'tags';
type MobilePane = 'map' | 'logbook';
type PendingDelete =
  | { kind: 'location'; location: SavedLocation }
  | { kind: 'tag'; tag: string; count: number };

function AppContent() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const {
    user,
    authReady,
    authLoading,
    authError,
    locations,
    allTags,
    isLoading: locationsLoading,
    signInWithGoogle,
    signOutUser,
    createLocation,
    updateLocation,
    togglePinLocation,
    deleteLocation,
  } = useLocations();

  const {
    position: currentPosition,
    accuracy,
    status: geoStatus,
    error: geoError,
    approxLabel,
    isLocating,
    isWatching,
    refreshPosition,
    startWatching,
    stopWatching,
    setManualPosition,
  } = useGeolocation();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('history');
  const [mobilePane, setMobilePane] = useState<MobilePane>('map');
  const [unit, setUnit] = useState<'metric' | 'imperial'>('metric');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTagFilter, setSelectedTagFilter] = useState<string | null>(null);

  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [editingLocation, setEditingLocation] = useState<SavedLocation | null>(null);
  const [focusTarget, setFocusTarget] = useState<(LatLng & { zoom?: number }) | null>(null);

  const [navigationTargetId, setNavigationTargetId] = useState<string | null>(null);
  const [navExpandTrigger, setNavExpandTrigger] = useState(0);
  const [travelMode, setTravelMode] = useState<TravelModeOption>('WALKING');
  const [routeRetryToken, setRouteRetryToken] = useState(0);
  const [isLoadingRoute, setIsLoadingRoute] = useState(false);
  const [routeSummary, setRouteSummary] = useState<ActiveRouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [dropPinMode, setDropPinMode] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [saveModalState, setSaveModalState] = useState<{
    isOpen: boolean;
    coords: LatLng | null;
    accuracy: number;
    initialTitle: string;
    initialAddress: string;
    isGeocoding: boolean;
    isMapDrop: boolean;
  }>({
    isOpen: false,
    coords: null,
    accuracy: 0,
    initialTitle: '',
    initialAddress: '',
    isGeocoding: false,
    isMapDrop: false,
  });

  const navigationTarget = useMemo(
    () => locations.find((l) => l.id === navigationTargetId) ?? null,
    [locations, navigationTargetId]
  );

  const hasAutoCenteredOnStartRef = useRef(false);

  useEffect(() => {
    if (hasAutoCenteredOnStartRef.current || locationsLoading) return;
    if (locations.length > 0) {
      hasAutoCenteredOnStartRef.current = true;
      return;
    }
    if (currentPosition && !focusTarget && !navigationTargetId && !selectedLocationId) {
      hasAutoCenteredOnStartRef.current = true;
      setFocusTarget({
        lat: currentPosition.lat,
        lng: currentPosition.lng,
        zoom: geoStatus === 'approximate' ? 13 : 16,
      });
    }
  }, [
    locationsLoading,
    locations.length,
    currentPosition,
    geoStatus,
    focusTarget,
    navigationTargetId,
    selectedLocationId,
  ]);

  const existingTagNames = useMemo(() => allTags.map((t) => t.tag), [allTags]);

  const pinnedLocations = useMemo(
    () => locations.filter((l) => l.isPinned),
    [locations]
  );

  const filteredLocations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return locations.filter((loc) => {
      if (activeTab === 'pinned' && !loc.isPinned) return false;
      if (selectedTagFilter && !loc.tags.includes(selectedTagFilter)) return false;
      if (!q) return true;
      return (
        loc.title.toLowerCase().includes(q) ||
        loc.address.toLowerCase().includes(q) ||
        loc.notes.toLowerCase().includes(q) ||
        loc.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [activeTab, locations, searchQuery, selectedTagFilter]);

  const openSaveFlowForCoords = useCallback(
    async (coords: LatLng, spotAccuracy: number, isMapDrop: boolean) => {
      setSaveModalState({
        isOpen: true,
        coords,
        accuracy: spotAccuracy,
        initialTitle: isMapDrop ? 'Pinned Spot' : 'Remembered Location',
        initialAddress: '',
        isGeocoding: true,
        isMapDrop,
      });

      const geo = await reverseGeocode(coords.lat, coords.lng);
      setSaveModalState((prev) => {
        if (!prev.isOpen || !prev.coords) return prev;
        if (prev.coords.lat !== coords.lat || prev.coords.lng !== coords.lng) return prev;
        return {
          ...prev,
          initialTitle: geo.shortLabel || prev.initialTitle,
          initialAddress: geo.formattedAddress || '',
          isGeocoding: false,
        };
      });
    },
    []
  );

  const handleCaptureCurrentLocation = useCallback(async () => {
    setIsCapturing(true);
    try {
      const fresh = await refreshPosition();
      const targetCoords = fresh
        ? { lat: fresh.lat, lng: fresh.lng }
        : currentPosition;
      const targetAcc = fresh ? fresh.accuracy : accuracy;

      if (targetCoords) {
        await openSaveFlowForCoords(targetCoords, targetAcc, false);
      } else {
        // Guide user to drop pin if GPS is blocked in this browser
        setDropPinMode(true);
        setMobilePane('map');
      }
    } finally {
      setIsCapturing(false);
    }
  }, [accuracy, currentPosition, openSaveFlowForCoords, refreshPosition]);

  const handleMapClickCoordinate = useCallback(
    (coords: LatLng) => {
      setDropPinMode(false);
      void openSaveFlowForCoords(coords, 0, true);
    },
    [openSaveFlowForCoords]
  );

  const handleSelectLocation = useCallback((loc: SavedLocation) => {
    setSelectedLocationId((prev) => (prev === loc.id ? null : loc.id));
    setFocusTarget({ lat: loc.lat, lng: loc.lng });
  }, []);

  const handleStartNavigate = useCallback(
    (loc: SavedLocation) => {
      setNavigationTargetId(loc.id);
      setSelectedLocationId(loc.id);
      setFocusTarget({ lat: loc.lat, lng: loc.lng });
      setRouteError(null);
      setNavExpandTrigger((n) => n + 1);
      if (!currentPosition) {
        void refreshPosition();
      }
    },
    [currentPosition, refreshPosition]
  );

  const handleStopNavigation = useCallback(() => {
    setNavigationTargetId(null);
    setSelectedLocationId(null);
    setRouteSummary(null);
    setRouteError(null);
  }, []);

  const handleLocateClick = useCallback(async () => {
    if (currentPosition) {
      setFocusTarget({
        lat: currentPosition.lat,
        lng: currentPosition.lng,
        zoom: geoStatus === 'approximate' ? 13 : 16,
      });
    }
    const fresh = await refreshPosition();
    if (fresh) {
      setFocusTarget({
        lat: fresh.lat,
        lng: fresh.lng,
        zoom: fresh.isApproximate ? 13 : 16,
      });
    }
  }, [currentPosition, geoStatus, refreshPosition]);

  const handleToggleLiveTracking = useCallback(() => {
    if (isWatching) {
      stopWatching();
    } else {
      startWatching();
    }
  }, [isWatching, startWatching, stopWatching]);

  const handleDeleteLocation = useCallback(
    async (id: string) => {
      if (navigationTargetId === id) {
        setNavigationTargetId(null);
        setRouteSummary(null);
      }
      if (selectedLocationId === id) {
        setSelectedLocationId(null);
      }
      await deleteLocation(id);
    },
    [deleteLocation, navigationTargetId, selectedLocationId]
  );

  const handleRemoveTagEverywhere = useCallback(
    async (tagToRemove: string) => {
      const matching = locations.filter((l) => l.tags.includes(tagToRemove));
      for (const loc of matching) {
        await updateLocation(loc.id, {
          tags: loc.tags.filter((t) => t !== tagToRemove),
        });
      }
      if (selectedTagFilter === tagToRemove) {
        setSelectedTagFilter(null);
      }
    },
    [locations, selectedTagFilter, updateLocation]
  );

  const requestDeleteLocation = useCallback(
    (id: string) => {
      const loc = locations.find((l) => l.id === id);
      if (loc) {
        setPendingDelete({ kind: 'location', location: loc });
      }
    },
    [locations]
  );

  const confirmPendingDelete = useCallback(async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      if (pendingDelete.kind === 'location') {
        const targetId = pendingDelete.location.id;
        await handleDeleteLocation(targetId);
        if (editingLocation?.id === targetId) {
          setEditingLocation(null);
        }
      } else {
        await handleRemoveTagEverywhere(pendingDelete.tag);
      }
      setPendingDelete(null);
    } finally {
      setIsDeleting(false);
    }
  }, [editingLocation, handleDeleteLocation, handleRemoveTagEverywhere, pendingDelete]);

  const latestPinned = pinnedLocations[0] ?? null;

  return (
    <div className="h-dvh w-full flex flex-col bg-slate-50 text-slate-900 overflow-hidden">
      {/* Case A Demo Key Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Three-Zone Top Bar */}
      <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-8 z-30">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('history');
            setSelectedTagFilter(null);
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 group"
        >
          {!logoError ? (
            <img
              src="/src/assets/images/waymark_logo.svg"
              alt="Waymark logo"
              referrerPolicy="no-referrer"
              onError={() => setLogoError(true)}
              className="w-8 h-8 rounded-full bg-transparent object-contain shrink-0 transition-transform duration-200 group-hover:scale-105"
            />
          ) : (
            <svg
              aria-hidden="true"
              viewBox="0 0 100 100"
              fill="none"
              className="w-8 h-8 shrink-0 transition-transform duration-200 group-hover:scale-105"
            >
              <circle cx="50" cy="50" r="45" stroke="#F97316" strokeWidth="6" />
              <path
                fill="#096560"
                fillRule="evenodd"
                d="M50 17C37.85 17 28 26.85 28 39C28 53.5 41.5 69.5 50 82C58.5 69.5 72 53.5 72 39C72 26.85 62.15 17 50 17ZM50 24.5C42 24.5 35.5 31 35.5 39C35.5 48.5 44 60 50 69C56 60 64.5 48.5 64.5 39C64.5 31 58 24.5 50 24.5Z"
              />
              <path
                d="M59.5 31.5L46.8 37.8L40.5 50.5Z"
                stroke="#096560"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d="M59.5 31.5L53.2 44.2L40.5 50.5Z"
                fill="#096560"
                stroke="#096560"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
            </svg>
          )}
          <span>Waymark</span>
        </a>

        {/* Zone 2: Concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeTab === 'history'
                ? 'text-slate-900 border-teal-700'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            History
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pinned')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeTab === 'pinned'
                ? 'text-slate-900 border-teal-700'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Pinned
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tags')}
            className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
              activeTab === 'tags'
                ? 'text-slate-900 border-teal-700'
                : 'border-transparent hover:text-slate-900'
            }`}
          >
            Tags
          </button>
          <button
            type="button"
            onClick={() => setUnit((u) => (u === 'metric' ? 'imperial' : 'metric'))}
            className="py-1 whitespace-nowrap shrink-0 border-b-2 border-transparent hover:text-slate-900 transition-colors tabular-nums"
          >
            {unit === 'metric' ? 'Units: km' : 'Units: mi'}
          </button>
          <button
            type="button"
            onClick={() => setShowAboutModal(true)}
            className="py-1 whitespace-nowrap shrink-0 border-b-2 border-transparent hover:text-slate-900 transition-colors"
          >
            About
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="shrink-0 flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setShowAboutModal(true)}
            title="About & License"
            aria-label="About and license"
            className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors"
          >
            <Info className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleCaptureCurrentLocation}
            disabled={isCapturing}
            className="min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-medium rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <MapPin className="w-4 h-4 shrink-0" />
            <span>{isCapturing ? 'Locating...' : 'Remember Location'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row relative">
        {/* Left Logbook / History Sidebar */}
        <aside
          className={`${
            mobilePane === 'logbook' ? 'flex' : 'hidden'
          } lg:flex flex-1 lg:flex-none flex-col w-full lg:w-[430px] xl:w-[460px] lg:h-full bg-slate-50 border-r border-slate-200 min-h-0`}
        >
          {/* Account Sync & GPS Status Strip */}
          <div className="px-4 py-3 bg-white border-b border-slate-200 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2 text-xs">
              {!authReady ? (
                <span className="text-slate-500">Checking account sync...</span>
              ) : user ? (
                <div className="flex items-center justify-between gap-2 w-full min-w-0">
                  <span className="text-slate-600 truncate">
                    Synced as <strong className="font-medium text-slate-900">{user.email}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={signOutUser}
                    className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0 font-medium"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-slate-600 truncate">
                    Saved locally on this device
                  </span>
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    disabled={authLoading}
                    className="text-teal-700 hover:text-teal-900 font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{authLoading ? 'Signing in...' : 'Sign in to sync'}</span>
                  </button>
                </div>
              )}
            </div>

            {authError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">
                {authError}
              </p>
            )}

            {/* Current GPS Position Readout */}
            <div className="pt-2 border-t border-slate-100 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-700">
                    {isLocating
                      ? 'Acquiring GPS fix...'
                      : geoStatus === 'manual'
                        ? 'Manual origin set'
                        : geoStatus === 'approximate'
                          ? approxLabel
                            ? `Approximate location (${approxLabel})`
                            : 'Approximate network location'
                          : geoStatus === 'ready'
                            ? 'Current GPS position'
                            : 'GPS position unavailable'}
                  </p>
                  <p className="text-xs font-mono tabular-nums text-slate-500 truncate">
                    {currentPosition
                      ? `${formatCoordinates(currentPosition.lat, currentPosition.lng)}${
                          accuracy > 0
                            ? accuracy >= 1000
                              ? ` · ±${(accuracy / 1000).toFixed(1)} km`
                              : ` · ±${accuracy} m`
                            : ''
                        }`
                      : 'Enable location or drop a pin on the map'}
                  </p>
                  {geoStatus === 'approximate' && !isLocating && (
                    <p className="text-[11px] text-slate-500">
                      Device GPS unavailable · Use Drop Pin for an exact spot
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleLocateClick()}
                    disabled={isLocating}
                    title="Locate current position and center map"
                    className="min-h-[36px] px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-slate-700 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <LocateFixed className={`w-3.5 h-3.5 ${isLocating ? 'animate-pulse text-teal-700' : ''}`} />
                    <span>{isLocating ? 'Locating...' : 'Locate'}</span>
                  </button>
                </div>
              </div>

              {geoError && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 leading-snug">
                  {geoError}
                </p>
              )}
            </div>
          </div>

          {/* Scrollable Workspace Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {/* Active Turn-by-Turn Navigation Panel */}
            {navigationTarget && (
              <div className="popup-float-in">
                <NavigationPanel
                  target={navigationTarget}
                  currentPosition={currentPosition}
                  travelMode={travelMode}
                  unit={unit}
                  isWatching={isWatching}
                  isLoadingRoute={isLoadingRoute}
                  routeSummary={routeSummary}
                  routeError={routeError}
                  onLocate={() => void handleLocateClick()}
                  onChangeTravelMode={setTravelMode}
                  onToggleLiveTracking={handleToggleLiveTracking}
                  onRetryRoute={() => setRouteRetryToken((t) => t + 1)}
                  onStopNavigation={handleStopNavigation}
                />
              </div>
            )}

            {/* Quick-Return Card for Latest Pinned Spot */}
            {!navigationTarget && latestPinned && activeTab !== 'tags' && (
              <div className="bg-white border border-amber-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-amber-800">
                    <Pin className="w-3.5 h-3.5" />
                    <span>Remembered spot</span>
                    {currentPosition && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDistance(
                            calculateHaversineMeters(currentPosition, {
                              lat: latestPinned.lat,
                              lng: latestPinned.lng,
                            }),
                            unit
                          )}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 font-display text-sm font-semibold text-slate-900 truncate">
                    {latestPinned.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleStartNavigate(latestPinned)}
                  className="min-h-[38px] px-3.5 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Return Here</span>
                </button>
              </div>
            )}

            {/* Mobile Tab Switcher inside Sidebar */}
            <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(['history', 'pinned', 'tags'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                    activeTab === tab
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            {activeTab === 'tags' ? (
              /* Custom Tags Directory View */
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Custom tags ({allTags.length})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className="text-xs font-medium text-teal-700 hover:underline"
                  >
                    Back to history
                  </button>
                </div>

                {allTags.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 text-center">
                    <Hash className="w-5 h-5 text-slate-400 mx-auto" />
                    <p className="mt-2 text-sm font-medium text-slate-900">No custom tags yet</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Add tags like Parking, Trailhead, or Cafe when saving or editing a location.
                    </p>
                  </div>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {allTags.map(({ tag, count }) => (
                      <div
                        key={tag}
                        className="px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTagFilter(tag);
                            setActiveTab('history');
                          }}
                          className="text-left min-w-0 flex-1 group"
                        >
                          <p className="text-sm font-medium text-slate-900 group-hover:text-teal-800 truncate">
                            #{tag}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {count} {count === 1 ? 'saved spot' : 'saved spots'}
                          </p>
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTagFilter(tag);
                              setActiveTab('history');
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50 rounded-md transition-colors"
                          >
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDelete({ kind: 'tag', tag, count })}
                            className="px-2.5 py-1 text-xs font-medium text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* History & Pinned Locations Feed */
              <>
                <div className="space-y-2.5">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search saved spots, notes, or tags..."
                      className="w-full pl-9 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Interactive Tag Filter Controls */}
                  {allTags.length > 0 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedTagFilter(null)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          selectedTagFilter === null
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        All ({locations.length})
                      </button>
                      {allTags.map(({ tag, count }) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setSelectedTagFilter((prev) => (prev === tag ? null : tag))
                          }
                          className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                            selectedTagFilter === tag
                              ? 'bg-teal-700 text-white'
                              : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          #{tag} ({count})
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {locationsLoading ? (
                  <div className="space-y-3">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="bg-white border border-slate-200 rounded-xl p-4 space-y-2 animate-pulse"
                      >
                        <div className="h-4 w-2/3 bg-slate-200 rounded" />
                        <div className="h-3 w-1/2 bg-slate-100 rounded" />
                        <div className="h-3 w-full bg-slate-100 rounded" />
                      </div>
                    ))}
                  </div>
                ) : filteredLocations.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 text-center">
                    <Compass className="w-6 h-6 text-teal-700 mx-auto" />
                    <h3 className="mt-2.5 font-display text-sm font-semibold text-slate-900">
                      {locations.length === 0
                        ? 'No remembered locations yet'
                        : 'No spots match your filter'}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                      {locations.length === 0
                        ? 'Save your current GPS location—like where you parked or started a hike—and navigate back here anytime.'
                        : 'Clear your search query or selected tag filter to view all saved locations.'}
                    </p>
                    {locations.length === 0 ? (
                      <button
                        type="button"
                        onClick={handleCaptureCurrentLocation}
                        className="mt-4 min-h-[40px] px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        <span>Save Current Spot</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSelectedTagFilter(null);
                          setActiveTab('history');
                        }}
                        className="mt-4 min-h-[38px] px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg transition-colors"
                      >
                        Reset Filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredLocations.map((loc) => (
                      <LocationCard
                        key={loc.id}
                        location={loc}
                        currentPosition={currentPosition}
                        unit={unit}
                        isSelected={selectedLocationId === loc.id}
                        isNavigating={navigationTargetId === loc.id}
                        onSelect={(item) => {
                          handleSelectLocation(item);
                          setMobilePane('map');
                        }}
                        onNavigate={(item) => {
                          handleStartNavigate(item);
                          setMobilePane('map');
                        }}
                        onEdit={(item) => setEditingLocation(item)}
                        onTogglePin={(id) => void togglePinLocation(id)}
                        onDelete={requestDeleteLocation}
                        onSelectTag={(tag) => setSelectedTagFilter(tag)}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <footer className="px-4 py-2.5 bg-white border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-500 shrink-0">
            <span className="truncate">© 2026 Vidul Nikolaev Petrov</span>
            <button
              type="button"
              onClick={() => setShowAboutModal(true)}
              className="font-medium text-teal-700 hover:text-teal-900 hover:underline whitespace-nowrap shrink-0"
            >
              MIT License
            </button>
          </footer>
        </aside>

        {/* Right Interactive Google Map Viewport */}
        <section
          aria-label="Interactive map"
          className={`${
            mobilePane === 'map' ? 'flex' : 'hidden'
          } lg:flex flex-1 min-h-0 relative`}
        >
          {navigationTarget && (
            <div className="lg:hidden absolute top-3 left-3 right-16 sm:right-40 z-20 pointer-events-auto popup-float-in">
              <NavigationPanel
                target={navigationTarget}
                currentPosition={currentPosition}
                travelMode={travelMode}
                unit={unit}
                isWatching={isWatching}
                isLoadingRoute={isLoadingRoute}
                routeSummary={routeSummary}
                routeError={routeError}
                compact
                expandTrigger={navExpandTrigger}
                onLocate={() => void handleLocateClick()}
                onChangeTravelMode={setTravelMode}
                onToggleLiveTracking={handleToggleLiveTracking}
                onRetryRoute={() => setRouteRetryToken((t) => t + 1)}
                onStopNavigation={handleStopNavigation}
              />
            </div>
          )}

          {MAPS_API_KEY ? (
            <APIProvider
              apiKey={MAPS_API_KEY}
              libraries={['marker', 'routes']}
              language="en"
              region="US"
            >
              <MapViewport
                currentPosition={currentPosition}
                locations={filteredLocations}
                selectedLocationId={selectedLocationId}
                navigationTarget={navigationTarget}
                travelMode={travelMode}
                isWatching={isWatching}
                routeRetryToken={routeRetryToken}
                dropPinMode={dropPinMode}
                focusTarget={focusTarget}
                onToggleDropPinMode={() => setDropPinMode((v) => !v)}
                onMapClickCoordinate={handleMapClickCoordinate}
                onStartNavigate={handleStartNavigate}
                onCancelNavigation={handleStopNavigation}
                onRecenterGps={() => void handleLocateClick()}
                onRouteLoading={setIsLoadingRoute}
                onRouteResult={setRouteSummary}
                onRouteError={setRouteError}
              />
            </APIProvider>
          ) : (
            <div className="h-full w-full flex items-center justify-center bg-slate-100 p-6">
              <div className="max-w-md bg-white border border-slate-200 rounded-2xl p-6 text-center">
                <MapIcon className="w-6 h-6 text-slate-400 mx-auto" />
                <h2 className="mt-2 font-display text-base font-semibold text-slate-900">
                  Google Maps key missing
                </h2>
                <p className="mt-1.5 text-sm text-slate-600">
                  Configure <code className="font-mono text-xs">VITE_GOOGLE_MAPS_API_KEY</code> in your environment to display the interactive map and compute routes.
                </p>
              </div>
            </div>
          )}
        </section>

        {/* Mobile Bottom Tab Switcher (compact <= 15% height) */}
        <nav
          aria-label="Mobile view switcher"
          className="lg:hidden shrink-0 z-30 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-2"
        >
          <button
            type="button"
            onClick={() => setMobilePane('map')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              mobilePane === 'map' ? 'text-teal-700' : 'text-slate-500'
            }`}
          >
            <MapIcon className="w-5 h-5" />
            <span>Map</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('logbook')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
              mobilePane === 'logbook' ? 'text-teal-700' : 'text-slate-500'
            }`}
          >
            <BookMarked className="w-5 h-5" />
            <span>History ({locations.length})</span>
          </button>
        </nav>
      </main>

      {/* Capture / Save Location Modal */}
      <SaveLocationModal
        isOpen={saveModalState.isOpen}
        coords={saveModalState.coords}
        accuracy={saveModalState.accuracy}
        initialTitle={saveModalState.initialTitle}
        initialAddress={saveModalState.initialAddress}
        isGeocoding={saveModalState.isGeocoding}
        isMapDrop={saveModalState.isMapDrop}
        existingUserTags={existingTagNames}
        onClose={() => setSaveModalState((prev) => ({ ...prev, isOpen: false }))}
        onSetAsCurrentOrigin={(coords) => {
          setManualPosition(coords);
          setFocusTarget(coords);
        }}
        onSave={async (payload) => {
          const saved = await createLocation(payload);
          setSelectedLocationId(saved.id);
          setFocusTarget({ lat: saved.lat, lng: saved.lng });
        }}
      />

      {/* Edit Saved Location Drawer */}
      <LocationDetailDrawer
        location={editingLocation}
        existingUserTags={existingTagNames}
        onClose={() => setEditingLocation(null)}
        onSave={async (id, updates) => {
          await updateLocation(id, updates);
        }}
        onNavigate={(loc) => {
          handleStartNavigate(loc);
          setMobilePane('map');
        }}
        onDelete={requestDeleteLocation}
      />

      {/* Delete Confirmation Dialog */}
      {pendingDelete && (
        <div className="fixed inset-0 z-[60] bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4 popup-backdrop-in">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delete-heading"
            className="w-full max-w-sm bg-white/80 backdrop-blur-md border border-white/60 rounded-2xl shadow-xl p-5 space-y-4 popup-dialog-in"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2
                  id="confirm-delete-heading"
                  className="font-display text-base font-semibold text-slate-900"
                >
                  {pendingDelete.kind === 'location'
                    ? 'Delete saved location?'
                    : `Remove #${pendingDelete.tag}?`}
                </h2>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  {pendingDelete.kind === 'location'
                    ? `"${pendingDelete.location.title}" will be permanently removed from your history.`
                    : `This tag will be removed from ${pendingDelete.count} ${
                        pendingDelete.count === 1 ? 'saved location' : 'saved locations'
                      }.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="min-h-[40px] px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void confirmPendingDelete()}
                className="min-h-[40px] px-4 py-2 bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors"
              >
                {isDeleting
                  ? 'Deleting...'
                  : pendingDelete.kind === 'location'
                    ? 'Delete'
                    : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* About & License Modal */}
      {showAboutModal && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/35 backdrop-blur-[2px] flex items-center justify-center p-4 popup-backdrop-in"
          onClick={() => setShowAboutModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="about-license-heading"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white/75 backdrop-blur-md border border-white/60 rounded-2xl shadow-xl p-5 space-y-4 popup-dialog-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="about-license-heading"
                  className="font-display text-base font-semibold text-slate-900"
                >
                  Waymark
                </h2>
                <p className="mt-1 text-xs text-slate-700">
                  Author: <strong className="font-medium text-slate-900">Vidul Nikolaev Petrov</strong>
                </p>
                <p className="text-xs text-slate-700">
                  License: <strong className="font-medium text-slate-900">MIT</strong>
                </p>
                <p className="text-xs text-slate-700">
                  Version: <strong className="font-medium font-mono tabular-nums text-slate-900">1.0.0</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAboutModal(false)}
                aria-label="Close about dialog"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100/80 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-[11px] leading-relaxed text-slate-700 max-h-56 overflow-y-auto space-y-2">
              <p className="font-semibold text-slate-800">MIT License</p>
              <p>Copyright (c) 2026 Vidul Nikolaev Petrov</p>
              <p>
                Permission is hereby granted, free of charge, to any person obtaining a copy of this
                software and associated documentation files (the &ldquo;Software&rdquo;), to deal
                in the Software without restriction, including without limitation the rights to use,
                copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
                Software, and to permit persons to whom the Software is furnished to do so, subject
                to the following conditions:
              </p>
              <p>
                The above copyright notice and this permission notice shall be included in all
                copies or substantial portions of the Software.
              </p>
              <p>
                THE SOFTWARE IS PROVIDED &ldquo;AS IS&rdquo;, WITHOUT WARRANTY OF ANY KIND, EXPRESS
                OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
                FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
                COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN
                AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH
                THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
