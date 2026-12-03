function loadAmapBasemap(container) {
  return new Promise((resolve) => {
    const script = document.createElement('script');
    let map;
    let settled = false;
    const timer = setTimeout(() => finish(false), 12000);

    function finish(ready) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.remove();
      delete window.jobmapAmapReady;
      if (!ready) {
        map?.destroy();
        container.remove();
      }
      resolve(ready ? map : null);
    }

    window._AMapSecurityConfig = { serviceHost: container.dataset.serviceHost };
    window.jobmapAmapReady = () => {
      if (settled) return;
      try {
        map = new window.AMap.Map(container.id, {
          viewMode: '2D',
          mapStyle: 'amap://styles/normal',
          center: [114.08, 22.64],
          zoom: 10,
          zooms: [9, 19],
          showIndoorMap: false,
        });
        map.on('complete', () => finish(true));
      } catch {
        finish(false);
      }
    };
    script.src = 'https://webapi.amap.com/maps?' + new URLSearchParams({ v: '2.0', key: container.dataset.key, callback: 'jobmapAmapReady' });
    script.onerror = () => finish(false);
    document.head.append(script);
  });
}

function setupEmployerMap(showJobs) {
  const stage = document.querySelector('.map-stage');
  const map = stage.querySelector('.district-map');
  const amapContainer = stage.querySelector('#amap-basemap');
  const tools = stage.querySelector('.map-tools');
  const popover = stage.querySelector('.employer-popover');
  const closeButton = popover.querySelector('.close-employer');
  const info = popover.querySelector('.employer-info');
  const markers = [...stage.querySelectorAll('.employer-marker')].map((element) => ({
    element,
    data: element.dataset,
    coordinate: [Number(element.dataset.lng), Number(element.dataset.lat)],
    button: element.querySelector('button'),
    line: element.querySelector('.marker-line'),
    template: element.querySelector('template'),
  }));
  const initial = map.viewBox.baseVal;
  const bounds = { width: initial.width, height: initial.height };
  let view = [0, 0, bounds.width, bounds.height];
  let openMarker;
  let selectedId = '';
  let drag;
  let amap;
  let layoutFrame;

  function scheduleLayout() {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(layout);
  }

  function layout() {
    const transform = amap ? null : map.getScreenCTM();
    if (!amap && !transform) return;
    const frame = stage.getBoundingClientRect();
    const labels = [];
    for (const marker of markers) {
      if (marker.element.hidden) continue;
      const point = amap ? amap.lngLatToContainer(marker.coordinate)
        : new DOMPoint(Number(marker.data.x), Number(marker.data.y)).matrixTransform(transform);
      const x = amap ? point.getX() : point.x - frame.left;
      const y = amap ? point.getY() : point.y - frame.top;
      const inFrame = x >= 6 && y >= 6 && x <= frame.width - 6 && y <= frame.height - (amap ? 26 : 6);
      marker.element.style.visibility = inFrame ? '' : 'hidden';
      if (!inFrame) continue;
      marker.element.style.left = x + 'px';
      marker.element.style.top = y + 'px';
      labels.push({ marker, x, y, w: marker.button.offsetWidth, h: marker.button.offsetHeight });
    }

    const reserved = tools.getBoundingClientRect();
    const occupied = labels.map(({ x, y }) => ({ left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 }));
    occupied.push({
      left: reserved.left - frame.left - 4, right: reserved.right - frame.left + 4,
      top: reserved.top - frame.top - 4, bottom: reserved.bottom - frame.top + 4,
    });
    if (amap) occupied.push({ left: 0, right: frame.width, top: frame.height - 24, bottom: frame.height });
    const gap = 4;
    for (const { marker, x, y, w, h } of labels) {
      // Only the label moves to avoid overlap. The dot stays at the public reference point.
      const candidates = [];
      for (let row = 0; row <= 5; row++) {
        const offset = row * (h + gap);
        for (const dy of row ? [-offset, offset] : [0]) {
          candidates.push({ x: x + 10, y: y + dy - h / 2 }, { x: x - w - 10, y: y + dy - h / 2 });
        }
      }
      const fits = (candidate) =>
        candidate.x >= 4 && candidate.x + w <= frame.width - 4 &&
        candidate.y >= 4 && candidate.y + h <= frame.height - 4 &&
        occupied.every((item) => candidate.x + w + gap <= item.left || candidate.x >= item.right + gap ||
          candidate.y + h + gap <= item.top || candidate.y >= item.bottom + gap);
      let box = candidates.find(fits);
      if (!box) {
        // At narrow widths, look for the nearest remaining space beyond the immediate columns.
        let nearest = Infinity;
        for (let left = 4; left + w <= frame.width - 4; left += 9) {
          for (let top = 4; top + h <= frame.height - 4; top += 9) {
            const distance = Math.hypot(left + w / 2 - x, top + h / 2 - y);
            if (distance < nearest && fits({ x: left, y: top })) {
              box = { x: left, y: top };
              nearest = distance;
            }
          }
        }
      }
      const left = box?.x ?? Math.max(4, Math.min(frame.width - w - 4, x + 10));
      const top = box?.y ?? Math.max(4, Math.min(frame.height - h - 4, y - h / 2));
      occupied.push({ left, top, right: left + w, bottom: top + h });
      marker.button.style.transform = `translate(${left - x}px, ${top - y}px)`;
      const dx = Math.min(left + w, Math.max(x, left)) - x;
      const dy = Math.min(top + h, Math.max(y, top)) - y;
      marker.line.style.width = Math.hypot(dx, dy) + 'px';
      marker.line.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
    }
  }

  function refreshPopover() {
    if (!openMarker) return;
    const count = Number(openMarker.data.count);
    const selected = openMarker.data.employer === selectedId;
    info.querySelector('.employer-jobs').textContent = count ? '当前筛选下有 ' + count + ' 条岗位' : '当前筛选下暂无岗位';
    const button = info.querySelector('[data-show-employer-jobs]');
    button.hidden = !count && !selected;
    button.textContent = selected ? '查看所有机构岗位' : '看该机构岗位';
  }

  function close(restoreFocus = false) {
    if (!openMarker) return;
    openMarker.button.setAttribute('aria-expanded', 'false');
    popover.hidden = true;
    if (restoreFocus) openMarker.button.focus();
    openMarker = undefined;
  }

  for (const marker of markers) {
    marker.element.querySelector('.marker-dot').addEventListener('click', () => marker.button.click());
    marker.button.addEventListener('click', () => {
      const wasOpen = openMarker === marker;
      close(wasOpen);
      if (wasOpen) return;
      openMarker = marker;
      marker.button.setAttribute('aria-expanded', 'true');
      info.replaceChildren(marker.template.content.cloneNode(true));
      popover.hidden = false;
      refreshPopover();
      closeButton.focus({ preventScroll: true });
      info.querySelector('[data-show-employer-jobs]').addEventListener('click', () => {
        showJobs(marker.data.employer, marker.data.name);
      });
    });
  }
  closeButton.addEventListener('click', () => close(true));
  stage.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openMarker) {
      event.preventDefault();
      close(true);
    }
  });
  function setView(x, y, width, height) {
    view = [
      Math.max(0, Math.min(bounds.width - width, x)),
      Math.max(0, Math.min(bounds.height - height, y)),
      width, height,
    ];
    map.setAttribute('viewBox', view.join(' '));
    map.toggleAttribute('data-pannable', width < bounds.width);
    tools.querySelector('[data-zoom="in"]').disabled = width <= bounds.width / 5;
    tools.querySelector('[data-zoom="out"]').disabled = width >= bounds.width;
    layout();
  }
  for (const button of tools.querySelectorAll('button')) {
    button.addEventListener('click', () => {
      const direction = button.dataset.zoom;
      if (amap) {
        if (direction === 'reset') {
          resetAmapView();
          return;
        }
        const [min, max] = amap.getZooms();
        const zoom = Math.min(max, Math.max(min, amap.getZoom() + (direction === 'in' ? 1 : -1)));
        if (openMarker) amap.setZoomAndCenter(zoom, openMarker.coordinate);
        else amap.setZoom(zoom);
        return;
      }
      if (direction === 'reset') {
        setView(0, 0, bounds.width, bounds.height);
        return;
      }
      const [x, y, width, height] = view;
      const factor = Math.max(bounds.width / (5 * width), Math.min(bounds.width / width, direction === 'in' ? 0.72 : 1 / 0.72));
      const centerX = openMarker ? Number(openMarker.data.x) : x + width / 2;
      const centerY = openMarker ? Number(openMarker.data.y) : y + height / 2;
      setView(centerX - width * factor / 2, centerY - height * factor / 2, width * factor, height * factor);
    });
  }
  map.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    close();
    if (view[2] === bounds.width) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, view };
    map.setPointerCapture(event.pointerId);
  });
  map.addEventListener('pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const scale = map.getScreenCTM().a;
    const [x, y, width, height] = drag.view;
    setView(x - (event.clientX - drag.x) / scale, y - (event.clientY - drag.y) / scale, width, height);
  });
  map.addEventListener('lostpointercapture', () => { drag = undefined; });
  new ResizeObserver(scheduleLayout).observe(stage);
  tools.hidden = false;
  stage.parentElement.querySelector('.map-key').hidden = false;
  setView(...view);

  function resetAmapView() {
    amap.setBounds(new window.AMap.Bounds([113.87, 22.46], [114.44, 22.81]));
  }

  function updateAmapButtons() {
    const [min, max] = amap.getZooms();
    tools.querySelector('[data-zoom="in"]').disabled = amap.getZoom() >= max;
    tools.querySelector('[data-zoom="out"]').disabled = amap.getZoom() <= min;
  }

  if (amapContainer) {
    loadAmapBasemap(amapContainer).then((provider) => {
      if (!provider) return;
      amap = provider;
      stage.dataset.basemap = 'amap';
      map.setAttribute('hidden', '');
      amapContainer.removeAttribute('aria-hidden');
      amap.on('click', () => close());
      for (const event of ['mapmove', 'moveend', 'zoomchange', 'zoomend', 'resize']) {
        amap.on(event, scheduleLayout);
      }
      amap.on('zoomchange', updateAmapButtons);
      resetAmapView();
      updateAmapButtons();
      scheduleLayout();
    });
  }

  return ({ counts, district, companyType, selected, restrictJobs, matchesQuery }) => {
    selectedId = selected;
    for (const marker of markers) {
      const { data, element, button } = marker;
      const count = counts.get(data.employer) || 0;
      const relevant = (!district || district === data.district) && (!companyType || companyType === data.companyType);
      element.hidden = !relevant || (!count && (restrictJobs || !matchesQuery(data)));
      data.count = count;
      element.classList.toggle('employer-selected', selected === data.employer);
      button.setAttribute('aria-label', data.name + (count ? '，' + count + ' 条匹配岗位' : '，暂无匹配岗位'));
    }
    if (openMarker?.element.hidden) close();
    refreshPopover();
    layout();
  };
}
