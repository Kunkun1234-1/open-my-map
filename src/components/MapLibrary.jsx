import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  Folder,
  Grid2X2,
  List,
  Menu,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api.js';
import { BASE_MAPS, normalizeBaseMapKey } from '../../shared/base-map.js';
import { useAuth } from '../auth.jsx';
import { useI18n } from '../i18n/index.jsx';
import { goBack, navigate } from '../navigation.js';
import LibrarySidebar from './library/LibrarySidebar.jsx';
import LibrarySortMenu from './library/LibrarySortMenu.jsx';
import LibraryHero from './library/LibraryHero.jsx';
import HomeOverview from './library/HomeOverview.jsx';
import WorkspaceAbout from './library/WorkspaceAbout.jsx';
import LibraryDialog from './library/LibraryDialog.jsx';
import MapsTable from './library/MapsTable.jsx';
import ProjectMembers from './library/ProjectMembers.jsx';
import ProjectsTable from './library/ProjectsTable.jsx';
import { relativeDate } from './library/helpers.js';
import './library/dashboard.css';
import './library/card-fill.css';
import './library/workspace-home.css';

const MAP_TABS = new Set(['all', 'created', 'shared', 'favorites', 'trash']);

function readLibraryLocation() {
  if (window.location.pathname !== '/') {
    return { section: 'home', projectId: 'all', tab: 'all', view: 'grid' };
  }
  const params = new URLSearchParams(window.location.search);
  const requestedSection = params.get('section');
  if (requestedSection === 'about') {
    return { section: 'about', projectId: 'all', tab: 'all', view: 'grid' };
  }
  if (requestedSection === 'projects') {
    return {
      section: 'projects',
      projectId: 'all',
      tab: 'all',
      view: params.get('view') === 'list' ? 'table' : 'grid',
    };
  }
  if (requestedSection !== 'maps') {
    return { section: 'home', projectId: 'all', tab: 'all', view: 'grid' };
  }
  const parsedProjectId = Number(params.get('project'));
  const projectId = Number.isInteger(parsedProjectId) && parsedProjectId > 0
    ? parsedProjectId
    : 'all';
  const requestedTab = params.get('tab');
  const tab = requestedTab === 'owned'
    ? 'created'
    : MAP_TABS.has(requestedTab)
      ? requestedTab
      : 'all';
  return {
    section: tab === 'trash' ? 'trash' : 'maps',
    projectId,
    tab: projectId === 'all' ? tab : 'all',
    view: params.get('view') === 'list' ? 'table' : 'grid',
  };
}

function libraryPath(section, projectId = 'all', tab = 'all', view) {
  if (section === 'home') return '/';
  if (section === 'about') return '/?section=about';
  const params = new URLSearchParams();
  if (section === 'projects') {
    params.set('section', 'projects');
  } else {
    params.set('section', 'maps');
    if (projectId !== 'all') params.set('project', String(projectId));
    const nextTab = section === 'trash' ? 'trash' : tab;
    if (nextTab !== 'all') params.set('tab', nextTab);
  }
  if (view === 'table') params.set('view', 'list');
  return `/?${params.toString()}`;
}

function isCreatedByUser(map, user) {
  if (!user) return false;
  if (map.created_by_user_id != null && map.created_by_user_id !== '') {
    return String(map.created_by_user_id) === String(user.id);
  }
  if (map.owner_user_id != null && map.owner_user_id !== '') {
    return String(map.owner_user_id) === String(user.id);
  }
  if (user.role === 'admin') return false;
  return map.my_role === 'owner' || Boolean(map.is_owner);
}

export default function MapLibrary() {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const appName = t('common.appName');

  useEffect(() => {
    document.title = appName;
  }, [appName]);

  const [initialLocation] = useState(readLibraryLocation);
  const [maps, setMaps] = useState([]);
  const [projects, setProjects] = useState([]);
  const [trashedMaps, setTrashedMaps] = useState([]);
  const [section, setSection] = useState(initialLocation.section);
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialLocation.projectId,
  );
  const [projectSwitching, setProjectSwitching] = useState(false);
  const [activeTab, setActiveTab] = useState(initialLocation.tab);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState({ field: 'modified', direction: 'desc' });
  const [basemapFilter, setBasemapFilter] = useState('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const [mapView, setMapView] = useState(
    initialLocation.view,
  );
  const [projectView, setProjectView] = useState(
    initialLocation.section === 'projects' ? initialLocation.view : 'grid',
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [slide, setSlide] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [dialogBusy, setDialogBusy] = useState(false);
  const [projectForm, setProjectForm] = useState({ name: '', description: '' });
  const [mapForm, setMapForm] = useState({ name: '', projectId: '' });
  const [inviteForm, setInviteForm] = useState({ email: '', role: 'editor' });
  const [membersOpen, setMembersOpen] = useState(false);
  const [membersRefreshKey, setMembersRefreshKey] = useState(0);
  const searchRef = useRef(null);
  const activityRef = useRef(null);
  const projectTransitionRef = useRef(null);
  const projectTransitionSequence = useRef(0);

  useEffect(() => () => {
    projectTransitionSequence.current += 1;
    projectTransitionRef.current?.skipTransition();
    projectTransitionRef.current = null;
  }, []);

  useEffect(() => {
    const restoreLibraryLocation = () => {
      const next = readLibraryLocation();
      setSection(next.section);
      setSelectedProjectId(next.projectId);
      setActiveTab(next.tab);
      setMapView(next.view);
      if (next.section === 'projects') setProjectView(next.view);
      else if (next.section === 'home') setProjectView('grid');
      setProjectSwitching(false);
      setMembersOpen(false);
      setSidebarOpen(false);
      setFilterOpen(false);
      setQuery('');
      setBasemapFilter('all');
    };
    window.addEventListener('popstate', restoreLibraryLocation);
    return () => window.removeEventListener('popstate', restoreLibraryLocation);
  }, []);

  const loadLibrary = useCallback(async () => {
    const [nextMaps, nextProjects, nextTrashed] = await Promise.all([
      api.maps(),
      api.projects(),
      api.trashedMaps(),
    ]);
    setMaps(nextMaps);
    setProjects(nextProjects);
    setTrashedMaps(nextTrashed);
    setSelectedProjectId((current) =>
      current === 'all' ||
      nextProjects.some((project) => project.id === current)
        ? current
        : 'all',
    );
  }, []);

  useEffect(() => {
    loadLibrary()
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [loadLibrary]);
  useEffect(() => {
    const onShortcut = (event) => {
      if (searchRef.current && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        setActivityOpen(false);
      }
    };
    document.addEventListener('keydown', onShortcut);
    return () => document.removeEventListener('keydown', onShortcut);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!activityOpen) return;
    const dismiss = (event) => {
      if (!activityRef.current?.contains(event.target)) setActivityOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [activityOpen]);

  const selectedProject = projects.find(
    (project) => project.id === selectedProjectId,
  );
  const editableProjects = projects.filter(
    (project) =>
      user?.role === 'admin' ||
      project.my_role === 'owner' ||
      project.my_role === 'editor',
  );
  const canManageProject =
    selectedProject &&
    (user?.role === 'admin' ||
      selectedProject.my_role === 'owner');
  const canCreateInProject = !selectedProject || editableProjects.some((project) => project.id === selectedProject.id);
  const isTrash = section === 'trash';
  const isProjects = section === 'projects';
  const isHome = section === 'home';
  const isAbout = section === 'about';
  const filterTab = isTrash ? 'trash' : activeTab;
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filtered = useMemo(() => {
    const source = isTrash ? trashedMaps : maps;
    const result = source.filter((map) => {
      if (
        selectedProjectId !== 'all' &&
        map.project_id !== Number(selectedProjectId)
      )
        return false;
      if (basemapFilter !== 'all' && normalizeBaseMapKey(map.base_map) !== basemapFilter)
        return false;
      if (
        normalizedQuery &&
        !`${map.name} ${map.description || ''} ${map.project_name || ''}`
          .toLocaleLowerCase()
          .includes(normalizedQuery)
      )
        return false;
      if (!isTrash && filterTab === 'favorites' && !map.is_favorite)
        return false;
      const created = isCreatedByUser(map, user);
      if (!isTrash && filterTab === 'created' && !created) return false;
      if (!isTrash && filterTab === 'shared' && created) return false;
      return true;
    });
    const dateField = sort.field === 'created' ? 'created_at' : 'updated_at';
    const direction = sort.direction === 'asc' ? 1 : -1;
    return result.sort((a, b) => {
      const order = sort.field === 'name'
        ? a.name.localeCompare(b.name, lang === 'zh' ? 'zh-Hans-u-co-pinyin' : lang)
        : (Date.parse(a[dateField]) || 0) - (Date.parse(b[dateField]) || 0);
      return direction * (order || a.id - b.id);
    });
  }, [
    maps,
    trashedMaps,
    isTrash,
    selectedProjectId,
    basemapFilter,
    normalizedQuery,
    filterTab,
    sort,
    lang,
    user,
  ]);
  const visibleProjects = [...projects]
    .filter(
      (project) =>
        !normalizedQuery ||
        `${project.name} ${project.description || ''}`
          .toLocaleLowerCase()
          .includes(normalizedQuery),
    )
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const tabs = [
    ['all', t('library.tabAll')],
    ['created', t('dashboard.created')],
    ['shared', t('library.tabShared')],
    ['favorites', t('dashboard.favorites')],
    ['trash', t('dashboard.trash')],
  ];

  const transitionProject = (update, switching = false) => {
    const sequence = ++projectTransitionSequence.current;
    projectTransitionRef.current?.skipTransition();
    projectTransitionRef.current = null;
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      flushSync(() => {
        setProjectSwitching(false);
        update();
      });
      return;
    }
    // Prepare the old selection before the browser captures its outgoing frame.
    flushSync(() => setProjectSwitching(switching));
    const transition = document.startViewTransition(() => {
      if (sequence === projectTransitionSequence.current) flushSync(update);
    });
    projectTransitionRef.current = transition;
    transition.ready.catch(() => {});
    const finish = () => {
      if (projectTransitionRef.current !== transition) return;
      projectTransitionRef.current = null;
      setProjectSwitching(false);
    };
    transition.finished.then(finish, finish);
  };
  const changeSection = (next) => {
    const nextSection = next === 'trash' ? 'trash' : next;
    const nextTab = next === 'trash' ? 'trash' : 'all';
    const update = () => {
      setSection(nextSection);
      setSelectedProjectId('all');
      setActiveTab(nextTab);
      setBasemapFilter('all');
      setMembersOpen(false);
      setSidebarOpen(false);
      setFilterOpen(false);
      setQuery('');
      setMapView('grid');
      if (nextSection === 'home' || nextSection === 'projects') setProjectView('grid');
      navigate(libraryPath(nextSection, 'all', nextTab));
      if (isAbout || nextSection === 'about') window.scrollTo(0, 0);
    };
    if (nextSection === 'projects' && selectedProjectId !== 'all') {
      transitionProject(update);
    } else {
      projectTransitionSequence.current += 1;
      projectTransitionRef.current?.skipTransition();
      projectTransitionRef.current = null;
      setProjectSwitching(false);
      update();
    }
  };
  const changeMapTab = (nextTab) => {
    const nextSection = nextTab === 'trash' ? 'trash' : 'maps';
    setSection(nextSection);
    setSelectedProjectId('all');
    setActiveTab(nextTab);
    setBasemapFilter('all');
    setMembersOpen(false);
    setFilterOpen(false);
    setQuery('');
    navigate(libraryPath(nextSection, 'all', nextTab, mapView));
  };
  const changeMapView = (nextView) => {
    setMapView(nextView);
    navigate(
      libraryPath(section, selectedProjectId, filterTab, nextView),
      { replace: true },
    );
  };
  const changeProjectView = (nextView) => {
    setProjectView(nextView);
    navigate(libraryPath('projects', 'all', 'all', nextView), {
      replace: true,
    });
  };
  const chooseProject = (projectId) => {
    const update = () => {
      const nextProjectId = Number(projectId);
      setSelectedProjectId(nextProjectId);
      setSection('maps');
      setMapView('grid');
      setActiveTab('all');
      setQuery('');
      setBasemapFilter('all');
      setFilterOpen(false);
      setMembersOpen(false);
      setSidebarOpen(false);
      navigate(libraryPath('maps', nextProjectId, 'all'));
    };
    if (selectedProjectId === Number(projectId) && section === 'maps') {
      update();
    } else {
      transitionProject(update, selectedProjectId !== 'all' && section === 'maps');
    }
  };
  const openDialog = (next) => {
    setError('');
    setDialog(next);
    setSidebarOpen(false);
  };
  const openCreateMap = () => {
    if (!canCreateInProject) return;
    if (!editableProjects.length) {
      openDialog('project');
      return;
    }
    const project =
      editableProjects.find((item) => item.id === selectedProjectId) ||
      editableProjects[0];
    setMapForm({ name: '', projectId: String(project.id) });
    openDialog('map');
  };
  const submitDialog = async (event) => {
    event.preventDefault();
    setDialogBusy(true);
    setError('');
    try {
      if (dialog === 'project') {
        const project = await api.createProject({
          name: projectForm.name.trim(),
          description: projectForm.description.trim(),
        });
        await loadLibrary();
        chooseProject(project.id);
        setProjectForm({ name: '', description: '' });
      } else if (dialog === 'map') {
        const map = await api.createMap({
          name: mapForm.name.trim(),
          projectId: Number(mapForm.projectId),
        });
        navigate(`/maps/${map.id}`);
      } else if (dialog === 'invite' && selectedProject) {
        await api.inviteProjectMember(selectedProject.id, {
          email: inviteForm.email.trim(),
          role: inviteForm.role,
        });
        setInviteForm({ email: '', role: 'editor' });
        setMembersOpen(true);
        setMembersRefreshKey((value) => value + 1);
        await loadLibrary();
      }
      setDialog(null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setDialogBusy(false);
    }
  };
  const emptyTitle = isTrash
    ? 'dashboard.emptyTrash'
    : filterTab === 'favorites'
      ? 'dashboard.emptyFavorites'
      : filterTab === 'shared'
        ? 'dashboard.emptyShared'
        : 'library.noMatchTitle';
  const emptyHint = isTrash
    ? 'dashboard.trashHint'
    : filterTab === 'favorites'
      ? 'dashboard.emptyFavoritesHint'
      : filterTab === 'shared'
        ? 'dashboard.emptySharedHint'
        : 'library.noMatchSearch';

  const searchControl = (
    <div className="dashboard-search">
      <Search size={16} aria-hidden="true" />
      <input
        ref={searchRef}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t(isHome ? 'dashboard.homeSearch' : 'dashboard.search')}
        aria-label={t(isHome ? 'dashboard.homeSearch' : 'dashboard.search')}
      />
      {query ? (
        <button
          type="button"
          onClick={() => setQuery('')}
          aria-label={t('editor.clearSearch')}
        >
          <X size={14} />
        </button>
      ) : null}
    </div>
  );

  return (
    <main className={`dashboard-page${isHome ? ' workspace-home' : ''}${isAbout ? ' workspace-about-page' : ''}`}>
      <LibrarySidebar
        user={user}
        projects={projects}
        section={section}
        selectedProjectId={selectedProjectId}
        animateProjectSelection={projectSwitching}
        onNavigate={changeSection}
        onProject={chooseProject}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        lang={lang}
        t={t}
      />
      <div className="dashboard-content" inert={sidebarOpen}>
        {!isAbout && <header className="dashboard-topbar on-white">
          <button
            className="icon-button dashboard-mobile-menu"
            onClick={() => setSidebarOpen(true)}
            aria-label={t('dashboard.openNavigation')}
          >
            <Menu size={21} />
          </button>
          {searchControl}
          <div className="dashboard-topbar-actions">
            <div className="dashboard-activity-anchor" ref={activityRef}>
              <button
                className="icon-button"
                onClick={() => setActivityOpen((value) => !value)}
                aria-label={t('dashboard.showActivity')}
                aria-expanded={activityOpen}
              >
                <Bell size={18} />
              </button>
              {activityOpen ? (
                <section className="dashboard-activity">
                  <h3>{t('dashboard.recentActivity')}</h3>
                  {maps.length ? (
                    [...maps]
                      .sort((a, b) =>
                        String(b.updated_at).localeCompare(
                          String(a.updated_at),
                        ),
                      )
                      .slice(0, 4)
                      .map((map) => (
                        <button
                          key={map.id}
                          onClick={() => navigate(`/maps/${map.id}`)}
                        >
                          <span className="space-icon space-color-0">
                            <Folder size={15} />
                          </span>
                          <span>
                            <strong>{map.name}</strong>
                            <small>
                              {t('dashboard.modified', {
                                date: relativeDate(map.updated_at, lang),
                              })}
                            </small>
                          </span>
                        </button>
                      ))
                  ) : (
                    <p>{t('dashboard.noActivity')}</p>
                  )}
                </section>
              ) : null}
            </div>
          </div>
        </header>}
        {isHome ? (
          <LibraryHero
            user={user}
            onCreateMap={openCreateMap}
            onCreateProject={() => openDialog('project')}
            t={t}
            slide={slide}
            setSlide={setSlide}
          />
        ) : null}
        <div className="dashboard-workspace">
          {error && !dialog ? (
            <div className="inline-error" role="alert">
              {error}
              <button
                className="icon-button"
                onClick={() => setError('')}
                aria-label={t('common.close')}
              >
                <X size={16} />
              </button>
            </div>
          ) : null}
          {isHome ? (
            <HomeOverview
              maps={maps}
              projects={projects}
              user={user}
              query={normalizedQuery}
              loading={loading}
              lang={lang}
              t={t}
              onMap={(mapId) => navigate(`/maps/${mapId}`)}
              onProject={chooseProject}
              onMoreMaps={() => changeSection('maps')}
              onMoreProjects={() => changeSection('projects')}
              onRefresh={loadLibrary}
              onToast={setToast}
            />
          ) : null}
          {isAbout ? (
            <WorkspaceAbout t={t} lang={lang} onNavigate={changeSection} onMenu={() => setSidebarOpen(true)}
              onCreate={canCreateInProject && !loading ? openCreateMap : undefined} />
          ) : null}
          {!isHome && !isProjects && !isAbout ? (
            <section
              key={selectedProjectId}
              className={`dashboard-maps-section${selectedProject && !isTrash ? ' is-project-detail' : ''}`}
              style={{ viewTransitionName: projectSwitching ? 'project-maps' : undefined }}
              aria-label={t('dashboard.yourMaps')}
            >
              {selectedProject && !isTrash ? (
                <div className="dashboard-project-breadcrumb">
                  <button type="button" onClick={() => goBack('/')}><ArrowLeft size={15} />{t('common.back')}</button>
                  <span>/</span>
                  <span>{selectedProject.name}</span>
                  <small>{t('dashboard.mapCount', { n: selectedProject.map_count || 0 })}</small>
                </div>
              ) : null}
              <div className="dashboard-section-toolbar">
                <div className="dashboard-section-heading">
                  <h2 className={!selectedProject || isTrash ? 'dashboard-library-title' : undefined}>
                    {!selectedProject || isTrash ? <span className="dashboard-title-reserve" aria-hidden="true">{t('dashboard.yourMaps')}</span> : null}
                    <span>{isTrash
                      ? t('dashboard.trash')
                      : selectedProject?.name || t('dashboard.yourMaps')}</span>
                  </h2>
                  {!selectedProject || isTrash ? (
                    <nav
                      className="dashboard-map-tabs"
                      aria-label={t('dashboard.yourMaps')}
                    >
                      {tabs.map(([key, label]) => (
                        <button
                          key={key}
                          className={filterTab === key ? 'active' : ''}
                          data-layout-label={label}
                          onClick={() => changeMapTab(key)}
                          aria-pressed={filterTab === key}
                        >
                          <span>{label}</span>
                        </button>
                      ))}
                    </nav>
                  ) : null}
                </div>
                <div className="dashboard-view-actions">
                  <div className="dashboard-view-toggle" role="group" aria-label={t('dashboard.mapViews')}>
                    <button type="button" className={mapView === 'grid' ? 'active' : ''} onClick={() => changeMapView('grid')} aria-label={t('dashboard.gridView')} aria-pressed={mapView === 'grid'} title={t('dashboard.gridView')}><Grid2X2 size={15} /></button>
                    <button type="button" className={mapView === 'table' ? 'active' : ''} onClick={() => changeMapView('table')} aria-label={t('dashboard.listView')} aria-pressed={mapView === 'table'} title={t('dashboard.listView')}><List size={16} /></button>
                  </div>
                  <LibrarySortMenu value={sort} onChange={(field) => setSort((current) => ({
                    field,
                    direction: field === current.field
                      ? (current.direction === 'asc' ? 'desc' : 'asc')
                      : (field === 'name' ? 'asc' : 'desc'),
                  }))} t={t} />
                  <button
                    className={`dashboard-filter-button${filterOpen ? ' active' : ''}`}
                    onClick={() => setFilterOpen((value) => !value)}
                    aria-expanded={filterOpen}
                  >
                    <SlidersHorizontal size={15} />
                    {t('dashboard.filter')}
                    {selectedProjectId !== 'all' || basemapFilter !== 'all' ? (
                      <span className="dashboard-filter-dot" />
                    ) : null}
                  </button>
                    <button
                      className={`dashboard-primary compact${isTrash ? ' dashboard-action-reserve' : ''}`}
                      onClick={openCreateMap}
                      disabled={isTrash || !canCreateInProject}
                      aria-hidden={isTrash || undefined}
                      tabIndex={isTrash ? -1 : undefined}
                    >
                      <Plus size={15} />
                      {t('library.createMap')}
                    </button>
                </div>
              </div>
              {filterOpen ? (
                <div className="dashboard-filter-panel">
                  <label>
                    {t('dashboard.chooseProject')}
                    <select
                      aria-label={t('dashboard.chooseProject')}
                      value={selectedProjectId}
                      onChange={(event) => {
                        const value = event.target.value;
                        if (isTrash) setSelectedProjectId(value === 'all' ? 'all' : Number(value));
                        else if (value === 'all') changeSection('maps');
                        else chooseProject(value);
                      }}
                    >
                      <option value="all">{t('dashboard.allProjects')}</option>
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t('dashboard.mapType')}
                    <select
                      aria-label={t('dashboard.mapType')}
                      value={basemapFilter}
                      onChange={(event) => setBasemapFilter(event.target.value)}
                    >
                      <option value="all">{t('dashboard.anyBasemap')}</option>
                      {Object.entries(BASE_MAPS).map(([key, option]) => (
                        <option key={key} value={key}>{lang === 'zh' ? option.name : option.englishName}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    className="text-button"
                    onClick={() => {
                      setSelectedProjectId('all');
                      setBasemapFilter('all');
                      setQuery('');
                    }}
                  >
                    {t('dashboard.clearFilters')}
                  </button>
                </div>
              ) : null}
              {selectedProject ? (
                <div className="dashboard-project-context">
                  <p>{selectedProject.description}</p>
                  <div>
                    <button
                      className="dashboard-secondary compact"
                      onClick={() => setMembersOpen((value) => !value)}
                    >
                      <Users size={15} />
                      {t(
                        membersOpen
                          ? 'library.collapseMembers'
                          : 'library.viewMembers',
                      )}
                    </button>
                    {canManageProject ? (
                      <button
                        className="dashboard-secondary compact"
                        onClick={() => openDialog('invite')}
                      >
                        <Plus size={15} />
                        {t('library.inviteMembers')}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {selectedProject && membersOpen ? (
                <ProjectMembers
                  key={selectedProject.id}
                  project={selectedProject}
                  canManage={canManageProject}
                  refreshKey={membersRefreshKey}
                  onChanged={loadLibrary}
                  t={t}
                />
              ) : null}
              {loading ? (
                <div
                  className="dashboard-table-loading"
                  aria-label={t('dashboard.loadingMaps')}
                >
                  {[0, 1, 2, 3].map((n) => (
                    <div key={n} />
                  ))}
                </div>
              ) : (
                <>
                  {filtered.length === 0 ? (
                    <div className="dashboard-empty">
                      <span>
                        {isTrash ? (
                          <Trash2 size={26} />
                        ) : filterTab === 'favorites' ? (
                          <Star size={26} />
                        ) : (
                          <Search size={26} />
                        )}
                      </span>
                      <h3>{t(emptyTitle)}</h3>
                      <p>{selectedProject && !isTrash && !normalizedQuery && basemapFilter === 'all' ? t('library.noMatchInProject', { name: selectedProject.name }) : t(emptyHint)}</p>
                      {!isTrash && canCreateInProject && !normalizedQuery && basemapFilter === 'all' ? <button className="dashboard-secondary" onClick={openCreateMap}><Plus size={15} />{t('library.createMap')}</button> : null}
                    </div>
                  ) : null}
                  {filtered.length > 0 ? (
                    <MapsTable
                      key={isTrash ? 'trash' : 'active'}
                      maps={filtered}
                      user={user}
                      lang={lang}
                      t={t}
                      trashed={isTrash}
                      view={mapView}
                      onOpen={(mapId) => navigate(`/maps/${mapId}`)}
                      onPreview={(mapId) => navigate(`/maps/${mapId}?preview=1`)}
                      onCreateMap={canCreateInProject && filterTab === 'all' && !normalizedQuery && basemapFilter === 'all' ? openCreateMap : undefined}
                      onRefresh={loadLibrary}
                      onToast={setToast}
                    />
                  ) : null}
                </>
              )}
            </section>
          ) : null}
          {!isTrash && isProjects ? (
            <section className="dashboard-projects-section" aria-label={t('dashboard.yourProjects')}>
              <div className="dashboard-section-toolbar">
                <div className="dashboard-section-heading">
                  <h2>{t('dashboard.yourProjects')}</h2>
                </div>
                <div className="dashboard-view-actions">
                  <div className="dashboard-view-toggle" role="group" aria-label={t('dashboard.projectViews')}>
                    <button type="button" className={projectView === 'grid' ? 'active' : ''} onClick={() => changeProjectView('grid')} aria-label={t('dashboard.projectGridView')} aria-pressed={projectView === 'grid'} title={t('dashboard.projectGridView')}><Grid2X2 size={15} /></button>
                    <button type="button" className={projectView === 'table' ? 'active' : ''} onClick={() => changeProjectView('table')} aria-label={t('dashboard.projectListView')} aria-pressed={projectView === 'table'} title={t('dashboard.projectListView')}><List size={16} /></button>
                  </div>
                  <button type="button" className="dashboard-primary compact" aria-label={t('library.createProject')} onClick={() => openDialog('project')}><Plus size={15} />{t('library.createProject')}</button>
                </div>
              </div>
              {!loading && visibleProjects.length === 0 ? (
                <div className="dashboard-empty dashboard-project-empty">
                  <Folder size={28} />
                  <h3>{t('dashboard.emptyProjects')}</h3>
                  <p>{t('dashboard.emptyProjectsHint')}</p>
                  <button
                    className="dashboard-secondary"
                    onClick={() => openDialog('project')}
                  >
                    <Plus size={15} />
                    {t('library.createProject')}
                  </button>
                </div>
              ) : (
                <ProjectsTable
                  projects={visibleProjects}
                  user={user}
                  lang={lang}
                  t={t}
                  view={projectView}
                  onOpen={chooseProject}
                  onCreateProject={() => openDialog('project')}
                  onRefresh={loadLibrary}
                  onToast={setToast}
                />
              )}
            </section>
          ) : null}
        </div>
      </div>
      {toast ? (
        <div className="dashboard-toast" role="status">
          <Check size={17} />
          {toast}
        </div>
      ) : null}
      {dialog ? (
        <LibraryDialog
          title={t(
            dialog === 'map'
              ? 'dashboard.createMapTitle'
              : dialog === 'invite'
                ? 'library.inviteMembers'
                : 'library.createProject',
          )}
          onClose={() => {
            if (!dialogBusy) {
              setDialog(null);
              setError('');
            }
          }}
          closeLabel={t('common.close')}
        >
          <form className="dialog-form" onSubmit={submitDialog}>
            {error ? (
              <div className="inline-error" role="alert">
                {error}
              </div>
            ) : null}
            {dialog === 'project' ? (
              <>
                <label>
                  {t('library.projectName')}
                  <input
                    autoFocus
                    required
                    maxLength={120}
                    value={projectForm.name}
                    onChange={(event) =>
                      setProjectForm({
                        ...projectForm,
                        name: event.target.value,
                      })
                    }
                    placeholder={t('library.projectNamePlaceholder')}
                  />
                </label>
                <label>
                  {t('library.projectDesc')}
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={projectForm.description}
                    onChange={(event) =>
                      setProjectForm({
                        ...projectForm,
                        description: event.target.value,
                      })
                    }
                    placeholder={t('library.projectDescPlaceholder')}
                  />
                </label>
              </>
            ) : dialog === 'map' ? (
              <>
                <label>
                  {t('dashboard.newMapName')}
                  <input
                    autoFocus
                    required
                    maxLength={120}
                    value={mapForm.name}
                    onChange={(event) =>
                      setMapForm({ ...mapForm, name: event.target.value })
                    }
                    placeholder={t('dashboard.mapNamePlaceholder')}
                  />
                </label>
                <label>
                  {t('dashboard.chooseProject')}
                  <span className="dashboard-project-select">
                    <select
                      aria-label={t('dashboard.chooseProject')}
                      value={mapForm.projectId}
                      onChange={(event) =>
                        setMapForm({ ...mapForm, projectId: event.target.value })
                      }
                    >
                      {editableProjects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={14} aria-hidden="true" />
                  </span>
                </label>
              </>
            ) : (
              <>
                <label>
                  {t('library.memberEmail')}
                  <input
                    autoFocus
                    required
                    type="email"
                    value={inviteForm.email}
                    onChange={(event) =>
                      setInviteForm({
                        ...inviteForm,
                        email: event.target.value,
                      })
                    }
                    placeholder={t('library.memberEmailPlaceholder')}
                  />
                </label>
                <label>
                  {t('library.projectRole')}
                  <select
                    aria-label={t('library.projectRole')}
                    value={inviteForm.role}
                    onChange={(event) =>
                      setInviteForm({ ...inviteForm, role: event.target.value })
                    }
                  >
                    <option value="editor">{t('library.roleEditor')}</option>
                    <option value="viewer">{t('library.roleViewer')}</option>
                  </select>
                </label>
              </>
            )}
            <footer className="dialog-actions">
              <button
                type="button"
                className="text-button"
                onClick={() => setDialog(null)}
                disabled={dialogBusy}
              >
                {t('common.cancel')}
              </button>
              <button
                className="dashboard-primary"
                disabled={
                  dialogBusy ||
                  (dialog === 'project' && !projectForm.name.trim()) ||
                  (dialog === 'map' && !mapForm.name.trim())
                }
              >
                {t(
                  dialogBusy
                    ? 'library.creating'
                    : dialog === 'invite'
                      ? 'library.sendInvite'
                      : dialog === 'map'
                        ? 'library.createMap'
                        : 'library.create',
                )}
              </button>
            </footer>
          </form>
        </LibraryDialog>
      ) : null}
    </main>
  );
}
