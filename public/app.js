const selectors = {
  metrics: document.querySelectorAll('[data-metric]'),
  searchInput: document.getElementById('searchInput'),
  typeSelect: document.getElementById('typeSelect'),
  projectFilter: document.getElementById('projectFilter'),
  statusFilter: document.getElementById('statusFilter'),
  searchButton: document.getElementById('searchButton'),
  searchResults: document.getElementById('searchResults'),
  refreshButton: document.getElementById('refreshButton'),
  primaryImportButton: document.getElementById('primaryImportButton'),
  kebabButton: document.getElementById('kebabButton'),
  headerMenu: document.getElementById('headerMenu'),
  importModal: document.getElementById('importModal'),
  importForm: document.getElementById('importForm'),
  fileInput: document.getElementById('fileInput'),
  dropzone: document.getElementById('dropzone'),
  closeModalButton: document.getElementById('closeModalButton'),
  cancelImportButton: document.getElementById('cancelImportButton'),
  progressWrapper: document.getElementById('progressWrapper'),
  progressBar: document.getElementById('progressBar'),
  toastStack: document.getElementById('toastStack')
};

const state = {
  jobId: null,
  polling: null,
  menuOpen: false
};

const formatNumber = value => {
  if (typeof value !== 'number') {
    return '—';
  }

  if (value >= 1000000) {
    return `${Math.round((value / 1000000) * 10) / 10}M`;
  }
  if (value >= 1000) {
    return `${Math.round((value / 1000) * 10) / 10}K`;
  }
  return value.toString();
};

const showToast = (message, variant = 'default') => {
  if (!selectors.toastStack) return;
  const toast = document.createElement('div');
  toast.className = `toast ${variant}`;
  toast.textContent = message;
  selectors.toastStack.appendChild(toast);
  setTimeout(() => {
    toast.classList.add('fade-out');
    const handleEnd = () => {
      toast.removeEventListener('transitionend', handleEnd);
      toast.remove();
    };
    toast.addEventListener('transitionend', handleEnd);
    setTimeout(() => {
      toast.removeEventListener('transitionend', handleEnd);
      toast.remove();
    }, 320);
  }, 4500);
};

const closeMenu = () => {
  if (!selectors.headerMenu) return;
  selectors.headerMenu.classList.remove('open');
  selectors.kebabButton?.setAttribute('aria-expanded', 'false');
  state.menuOpen = false;
};

const toggleMenu = () => {
  if (!selectors.headerMenu || !selectors.kebabButton) return;
  state.menuOpen = !state.menuOpen;
  selectors.headerMenu.classList.toggle('open', state.menuOpen);
  selectors.kebabButton.setAttribute('aria-expanded', String(state.menuOpen));
};

const openModal = () => {
  selectors.importModal?.classList.add('open');
  selectors.importModal?.setAttribute('aria-hidden', 'false');
  selectors.progressWrapper?.setAttribute('hidden', '');
  selectors.progressBar?.style.setProperty('width', '0%');
  selectors.importForm?.reset();
};

const closeModal = () => {
  selectors.importModal?.classList.remove('open');
  selectors.importModal?.setAttribute('aria-hidden', 'true');
  selectors.importForm?.reset();
  selectors.progressWrapper?.setAttribute('hidden', '');
  selectors.progressBar?.style.setProperty('width', '0%');
};

const renderStats = stats => {
  if (!stats) {
    selectors.metrics.forEach(node => {
      node.textContent = '—';
    });
    return;
  }

  selectors.metrics.forEach(node => {
    const metric = node.dataset.metric;
    const value = stats[metric];
    node.textContent = formatNumber(typeof value === 'number' ? value : 0);
  });
};

const renderEmptyResults = () => {
  if (!selectors.searchResults) return;
  selectors.searchResults.innerHTML = `
    <div class="empty-state">
      <h2>Import a backup to get started</h2>
      <p>Once a backup is imported you can search issues, projects, users, and custom fields.</p>
    </div>
  `;
};

const renderSearchResults = payload => {
  if (!selectors.searchResults) return;
  if (!payload || !payload.results || payload.results.length === 0) {
    selectors.searchResults.innerHTML = `
      <div class="empty-state">
        <h2>No matches found</h2>
        <p>Try adjusting your search query or filters.</p>
      </div>
    `;
    return;
  }

  const heading = `
    <div class="result-meta">
      Showing ${payload.returned} of ${payload.total} ${payload.type} ${payload.query ? `for “${payload.query}”` : ''}
    </div>
  `;

  const items = payload.results
    .map(result => {
      if (payload.type === 'issues') {
        return `
          <article class="search-result-item">
            <header>
              <div class="result-title">${result.key ?? '(no key)'} · ${result.summary ?? ''}</div>
              <div class="result-meta">
                <span>${result.projectKey ?? ''}</span>
                <span>${result.status ?? ''}</span>
                <span>${result.issueType ?? ''}</span>
              </div>
            </header>
            <div class="result-meta">
              <span>Reporter: ${result.reporter ?? '—'}</span>
              <span>Assignee: ${result.assignee ?? '—'}</span>
              <span>Updated: ${result.updated ? new Date(result.updated).toLocaleString() : '—'}</span>
            </div>
            ${result.snippet ? `<p class="result-snippet">${result.snippet}</p>` : ''}
          </article>
        `;
      }

      if (payload.type === 'projects') {
        return `
          <article class="search-result-item">
            <header>
              <div class="result-title">${result.key ?? ''} · ${result.name ?? ''}</div>
              <div class="result-meta">
                <span>Lead: ${result.lead ?? '—'}</span>
                <span>${result.componentCount ?? 0} components</span>
                <span>${result.versionCount ?? 0} versions</span>
              </div>
            </header>
            ${result.description ? `<p class="result-snippet">${result.description}</p>` : ''}
          </article>
        `;
      }

      if (payload.type === 'users') {
        return `
          <article class="search-result-item">
            <header>
              <div class="result-title">${result.displayName ?? ''}</div>
              <div class="result-meta">
                <span>${result.username ?? ''}</span>
                <span>${result.active ? 'Active' : 'Inactive'}</span>
              </div>
            </header>
            <div class="result-meta">
              <span>${result.email ?? ''}</span>
            </div>
          </article>
        `;
      }

      return `
        <article class="search-result-item">
          <header>
            <div class="result-title">${result.name ?? ''}</div>
            <div class="result-meta">
              <span>${result.id ?? ''}</span>
              <span>${result.type ?? ''}</span>
              <span>${result.optionCount ?? 0} options</span>
            </div>
          </header>
          ${result.description ? `<p class="result-snippet">${result.description}</p>` : ''}
        </article>
      `;
    })
    .join('');

  selectors.searchResults.innerHTML = heading + items;
};

const loadStats = async jobId => {
  try {
    const queryParam = jobId ? `?jobId=${encodeURIComponent(jobId)}` : '';
    const response = await fetch(`/api/stats${queryParam}`);
    if (!response.ok) {
      state.jobId = null;
      renderStats(null);
      return null;
    }
    const data = await response.json();
    renderStats(data.stats);
    state.jobId = data.jobId;
    return data;
  } catch (error) {
    console.error('Failed to load stats', error);
    state.jobId = null;
    renderStats(null);
    return null;
  }
};

const performSearch = async () => {
  if (!state.jobId) {
    renderEmptyResults();
    return;
  }

  const params = new URLSearchParams({
    jobId: state.jobId,
    q: selectors.searchInput?.value ?? '',
    type: selectors.typeSelect?.value ?? 'issues',
    projectKey: selectors.projectFilter?.value ?? '',
    status: selectors.statusFilter?.value ?? ''
  });

  try {
    const response = await fetch(`/api/search?${params.toString()}`);
    if (response.status === 404) {
      state.jobId = null;
      renderEmptyResults();
      return;
    }
    if (!response.ok) {
      throw new Error('Search failed');
    }
    const payload = await response.json();
    renderSearchResults(payload);
  } catch (error) {
    console.error('Search error', error);
    showToast('Search failed. Please try again.', 'error');
  }
};

const pollJobStatus = async jobId => {
  let isActive = true;

  const clear = () => {
    isActive = false;
    if (state.polling) {
      clearInterval(state.polling);
      state.polling = null;
    }
  };

  return new Promise((resolve, reject) => {
    const poll = async () => {
      if (!isActive) return;

      try {
        const response = await fetch(`/api/import/${jobId}/status`);
        if (!response.ok) {
          throw new Error('Failed to fetch import status');
        }
        const data = await response.json();
        if (selectors.progressBar && typeof data.progress === 'number') {
          selectors.progressBar.style.width = `${Math.min(Math.max(data.progress, 0), 100)}%`;
        }

        if (data.status === 'completed') {
          clear();
          resolve(data);
        } else if (data.status === 'failed') {
          clear();
          const friendly = data.error ? `Import failed: ${data.error}` : 'Import failed.';
          reject(new Error(friendly));
        }
      } catch (error) {
        clear();
        reject(error);
      }
    };

    poll();
    state.polling = setInterval(poll, 750);
  });
};

const handleImportSubmit = async event => {
  event.preventDefault();
  const file = selectors.fileInput?.files?.[0];
  if (!file) {
    showToast('Please choose a backup file to import.', 'warning');
    return;
  }

  const formData = new FormData();
  formData.append('file', file);

  selectors.progressWrapper?.removeAttribute('hidden');
  selectors.progressBar?.style.setProperty('width', '5%');

  try {
    const response = await fetch('/api/import', {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || 'Failed to queue import.');
    }

    const job = await response.json();
    state.jobId = job.jobId;
    showToast('Import started. Parsing backup…', 'success');

    const finalStatus = await pollJobStatus(job.jobId);
    selectors.progressBar?.style.setProperty('width', '100%');
    showToast('Import completed successfully.', 'success');
    closeModal();

    const stats = await loadStats(job.jobId);
    if (stats?.warnings?.length) {
      stats.warnings.forEach(warning => showToast(warning, 'warning'));
    }
    await performSearch();
  } catch (error) {
    console.error('Import error', error);
    showToast(error.message || 'Import failed.', 'error');
    selectors.progressWrapper?.setAttribute('hidden', '');
    selectors.progressBar?.style.setProperty('width', '0%');
  }
};

const setupDragAndDrop = () => {
  if (!selectors.dropzone) return;

  const preventDefaults = event => {
    event.preventDefault();
    event.stopPropagation();
  };

  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    selectors.dropzone.addEventListener(eventName, preventDefaults);
  });

  ['dragenter', 'dragover'].forEach(eventName => {
    selectors.dropzone.addEventListener(eventName, () => {
      selectors.dropzone.classList.add('dragging');
    });
  });

  ['dragleave', 'drop'].forEach(eventName => {
    selectors.dropzone.addEventListener(eventName, () => {
      selectors.dropzone.classList.remove('dragging');
    });
  });

  selectors.dropzone.addEventListener('drop', event => {
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      try {
        const dt = new DataTransfer();
        Array.from(event.dataTransfer.files).forEach(item => dt.items.add(item));
        selectors.fileInput.files = dt.files;
      } catch {
        selectors.fileInput.value = '';
        showToast('Drag-and-drop is not supported in this browser. Please use “Browse”.', 'warning');
      }
    }
  });
};

const wireEvents = () => {
  selectors.refreshButton?.addEventListener('click', () => {
    loadStats(state.jobId);
    performSearch();
  });

  selectors.primaryImportButton?.addEventListener('click', () => {
    openModal();
  });

  selectors.kebabButton?.addEventListener('click', () => {
    toggleMenu();
  });

  document.addEventListener('click', event => {
    if (
      state.menuOpen &&
      selectors.headerMenu &&
      selectors.kebabButton &&
      !selectors.headerMenu.contains(event.target) &&
      !selectors.kebabButton.contains(event.target)
    ) {
      closeMenu();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      closeMenu();
      closeModal();
    }
  });

  selectors.headerMenu?.addEventListener('click', event => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return;
    }

    const action = target.dataset.action;
    if (!action) return;

    switch (action) {
      case 'open-import':
        closeMenu();
        openModal();
        break;
      case 'download-sample':
        closeMenu();
        window.open('/api/sample-backup', '_blank');
        break;
      case 'view-help':
        closeMenu();
        showToast('Documentation is coming soon. Check the PRD in docs/prd.md.', 'warning');
        break;
      default:
        break;
    }
  });

  selectors.closeModalButton?.addEventListener('click', () => {
    closeModal();
  });

  selectors.cancelImportButton?.addEventListener('click', () => {
    closeModal();
  });

  selectors.importForm?.addEventListener('submit', handleImportSubmit);

  selectors.searchButton?.addEventListener('click', () => {
    performSearch();
  });

  selectors.searchInput?.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      performSearch();
    }
  });
};

const init = async () => {
  renderStats(null);
  renderEmptyResults();
  await loadStats();
  await performSearch();
  setupDragAndDrop();
  wireEvents();
};

init().catch(error => {
  console.error('Initialization error', error);
});
