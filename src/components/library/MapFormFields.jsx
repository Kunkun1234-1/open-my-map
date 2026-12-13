import { ChevronDown } from 'lucide-react';
import { useI18n } from '../../i18n/index.jsx';

export default function MapFormFields({ mapForm, setMapForm, editableProjects, autoFocus = true }) {
  const { t } = useI18n();
  return (
    <>
      <label>
        {t('dashboard.newMapName')}
        <input
          autoFocus={autoFocus}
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
  );
}
