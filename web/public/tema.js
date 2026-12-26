// Runs before the first paint, so the page never flashes in the other theme.
try { if (localStorage.getItem('tema') === 'lapangan') document.documentElement.dataset.tema = 'lapangan' } catch { /* private mode */ }
