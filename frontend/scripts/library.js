// # Data library — search exercises and foods
(async function () {
  // # Find a library element using its shared prefix
  const get = (id) => document.getElementById('lib-' + id);
  const labels = {
    exercises: 'Exercises',
    indb: 'Indian recipes',
    usda: 'USDA foods',
  };
  const query = get('query'),
    status = get('status'),
    list = get('items');
  // # Create a text element without inserting raw HTML
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  let data;
  try {
    data = await api('/api/library');
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  let active = 'exercises',
    limit = 9;
  // # Format energy and macros with missing values marked
  const nutrition = (r) =>
    `${r.kcal ?? '—'} kcal · Protein ${r.protein ?? '—'} g · Carbs ${r.carbs ?? '—'} g · Fat ${r.fat ?? '—'} g`;

  // # Data library — apply search and ingredient filters
  function render() {
    const terms = query.value.trim().toLowerCase().split(/\s+/);
    if (active !== 'exercises' && savedExclusions === null) {
      list.replaceChildren();
      get('more').hidden = true;
      status.textContent = 'Waiting for saved ingredient exclusions…';
      return;
    }
    const avoid = savedExclusions || [];
    // # Filter the selected collection by exclusions and keywords
    const rows = data[active].filter((r) => {
      // # Remove food records matching excluded groups
      if (avoid.length && r.review?.listed === false) return false;
      if (r.review && r.review.flags.some((group) => avoid.includes(group))) return false;
      const text = [r.name, r.equipment, r.category, r.level, r.primaryMuscles, r.secondaryMuscles]
        .join(' ')
        .toLowerCase();
      // # Require every search term to match
      return terms.every((term) => text.includes(term));
    });
    const exercise = active === 'exercises';
    status.textContent =
      rows.length +
      ' results · ' +
      (exercise
        ? 'Free Exercise DB · Expand a movement for instructions.'
        : (active === 'indb' ? 'Indian Nutrient Databank' : 'USDA Foundation Foods') +
          ' · Per 100 g. Verify labels and preparation.');
    if (!exercise)
      status.textContent += avoid.length
        ? ' Name-only records hidden. Hidden matches · ' + avoid.join(', ')
        : ' Set exclusions in Meal planner.';
    list.replaceChildren();
    for (const r of rows.slice(0, limit)) {
      const wrapper = element('article', '');
      const card = exercise ? element('details', '') : wrapper;
      card.append(element(exercise ? 'summary' : 'b', r.name));
      if (exercise) {
        card.append(
          element('p', [r.level, r.equipment, r.primaryMuscles.join(', ')].filter(Boolean).join(' · ')),
        );
        // # Use the planner's instruction fallback for incomplete catalogue entries.
        const instructions = exerciseSteps(r);
        if (instructions.length) {
          const steps = element('ol', '');
          for (const step of instructions) steps.append(element('li', step));
          card.append(steps);
        } else {
          card.append(element('p', 'No written steps available. See the tutorial below.'));
        }
        const tutorial = element('a', 'YouTube tutorial ↗');
        tutorial.className = 'tutorial-btn';
        tutorial.href =
          'https://www.youtube.com/results?search_query=' +
          encodeURIComponent(
            [r.name, r.equipment, 'proper form exercise tutorial'].filter(Boolean).join(' '),
          );
        tutorial.target = '_blank';
        tutorial.rel = 'noopener noreferrer';
        tutorial.setAttribute('aria-label', 'Find ' + r.name + ' tutorials on YouTube (opens in a new tab)');
        // Show the video link alongside the instructions when a movement opens.
        card.append(tutorial);
        wrapper.append(card);
      } else {
        card.append(element('p', nutrition(r)));
        addScreening(card, r.review);
        if (r.unit && r.serving.kcal != null)
          card.append(element('small', 'Per serving (' + r.unit + ') · ' + nutrition(r.serving)));
      }
      list.append(wrapper);
    }
    get('more').hidden = rows.length <= limit;
    for (const b of get('tabs').children) {
      b.classList.toggle('active', b.value === active);
      b.setAttribute('aria-pressed', String(b.value === active));
    }
  }
  // # Library tabs — clear the old search when switching food or exercise lists
  for (const [key, label] of Object.entries(labels)) {
    const button = element('button', label + ' · ' + data[key].length.toLocaleString());
    button.className = 'filter';
    button.value = key;
    // # Start each category with a fresh search
    button.onclick = () => {
      active = key;
      query.value = '';
      limit = 9;
      render();
    };
    get('tabs').append(button);
  }
  // # Editing checkboxes only changes a draft until preferences are saved.
  document.addEventListener('filters-ready', () => {
    if (active === 'exercises') return;
    limit = 9;
    render();
  });
  // # Reset pagination when the query changes
  query.oninput = () => {
    limit = 9;
    render();
  };
  // # Reveal another group of matching records
  get('more').onclick = () => {
    limit += 9;
    render();
  };
  render();
})();
