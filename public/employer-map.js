const mapAppearance = matchMedia('(prefers-color-scheme: dark)');
const mapStyle = () => mapAppearance.matches ? 'amap://styles/darkblue' : 'amap://styles/whitesmoke';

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
          mapStyle: mapStyle(),
          center: [114.08, 22.64],
          zoom: 11,
          features: ['bg', 'road'],
          resizeEnable: true,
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

function setupEmployerMap(showJobs, showList) {
  const stage = document.querySelector('.map-stage');
  const map = stage.querySelector('.district-map');
  const amapContainer = stage.querySelector('#amap-basemap');
  const tools = stage.querySelector('.map-tools');
  const popover = stage.querySelector('.employer-popover');
  const closeButton = popover.querySelector('.close-employer');
  const info = popover.querySelector('.employer-info');
  const districtBar = document.querySelector('.map-head');
  const searchPane = document.querySelector('.search-pane');
  const filterBadge = stage.parentElement.querySelector('.map-filters');
  const mapKey = stage.parentElement.querySelector('.map-key');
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
  let previousSet;
  let drag;
  let amap;
  let layoutFrame;
  const chooser = document.createElement('dialog');
  chooser.className = 'cluster-menu';
  chooser.setAttribute('aria-label', '附近公司');
  document.body.append(chooser);
  chooser.addEventListener('click', event => {
    const r = chooser.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) chooser.close();
  });
  function chooseNearby(group) {
    const header = document.createElement('div');
    header.className = 'detail-head';
    const title = document.createElement('h2');
    title.textContent = '附近 ' + group.length + ' 家机构';
    const dismiss = document.createElement('button');
    dismiss.setAttribute('aria-label', '关闭附近机构');
    dismiss.append(document.querySelector('#remove-icon').content.cloneNode(true));
    dismiss.onclick = () => chooser.close();
    header.append(title, dismiss);
    chooser.replaceChildren(header);
    for (const item of group) {
      const option = document.createElement('button');
      const count = document.createElement('span');
      count.textContent = Number(item.data.count) ? item.data.count + ' 条岗位' : '仅入口';
      option.append(item.button.querySelector('.logo').cloneNode(true), item.data.name, count);
      option.onclick = () => { chooser.close(); showJobs(item.data.employer); };
      chooser.append(option);
    }
    chooser.showModal();
  }

  function scheduleLayout() {
    cancelAnimationFrame(layoutFrame);
    layoutFrame = requestAnimationFrame(layout);
  }

  function layout() {
    const transform = amap ? null : map.getScreenCTM();
    if (!amap && !transform) return;
    const frame = stage.getBoundingClientRect();
    const labels = [];
    const radius = frame.width <= 760 ? 46 : 24;
    const boundary = mapRect();
    const pad = 4;
    const byPriority = [...markers].sort((a, b) => Number(b === openMarker) - Number(a === openMarker)
      || Number(b.data.count) - Number(a.data.count));
    for (const marker of byPriority) {
      if (marker.element.hidden) continue;
      marker.element.classList.remove('clustered', 'cluster-head');
      marker.group = [marker];
      marker.button.querySelector('.pin-count').textContent = marker.data.count;
      marker.button.querySelector('.pin-count').hidden = !Number(marker.data.count);
      marker.button.setAttribute('aria-label', marker.label);
      const point = amap ? amap.lngLatToContainer(marker.coordinate)
        : new DOMPoint(Number(marker.data.x), Number(marker.data.y)).matrixTransform(transform);
      const x = amap ? point.getX() : point.x - frame.left;
      const y = amap ? point.getY() : point.y - frame.top;
      const inFrame = x >= boundary.left && y >= boundary.top && x <= boundary.right && y <= boundary.bottom;
      marker.element.style.visibility = inFrame ? '' : 'hidden';
      if (!inFrame) continue;
      marker.element.style.left = x + 'px';
      marker.element.style.top = y + 'px';
      const parent = labels.find(label => label.marker !== openMarker && Math.hypot(label.x - x, label.y - y) < radius);
      if (parent) {
        parent.marker.group.push(marker);
        marker.element.classList.add('clustered');
      } else labels.push({ marker, x, y });
    }
    for (const label of labels) {
      const { marker } = label;
      if (marker.group.length > 1) {
        marker.element.classList.add('cluster-head');
        const badge = marker.button.querySelector('.pin-count');
        badge.hidden = false;
        badge.textContent = '等 ' + marker.group.length + ' 家';
        marker.button.setAttribute('aria-label', '附近机构：' + marker.group.map(m => m.data.name).join('、'));
      }
      label.w = marker.button.offsetWidth;
      label.h = marker.button.offsetHeight;
    }

    labels.sort((a, b) => Number(b.marker === openMarker) - Number(a.marker === openMarker));
    const occupied = labels.map(({ x, y }) => ({ left: x - 6, right: x + 6, top: y - 6, bottom: y + 6 }));
    for (const control of [tools, popover, filterBadge, mapKey]) {
      if (!control.offsetWidth || getComputedStyle(control).visibility === 'hidden') continue;
      const rect = control.getBoundingClientRect();
      occupied.push({ left: rect.left - frame.left, right: rect.right - frame.left,
        top: rect.top - frame.top, bottom: rect.bottom - frame.top });
    }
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
        candidate.x >= boundary.left + pad && candidate.x + w <= boundary.right - pad &&
        candidate.y >= boundary.top && candidate.y + h <= boundary.bottom &&
        occupied.every((item) => candidate.x + w + gap <= item.left || candidate.x >= item.right + gap ||
          candidate.y + h + gap <= item.top || candidate.y >= item.bottom + gap);
      let box = candidates.find(fits);
      if (!box) {
        // At narrow widths, look for the nearest remaining space beyond the immediate columns.
        let nearest = Infinity;
        for (let left = boundary.left; left + w <= boundary.right; left += 9) {
          for (let top = boundary.top; top + h <= boundary.bottom; top += 9) {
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

  // Keep the geographic centre in the visible area between the floating panels.
  function mapRect(focus = false) {
    const compact = matchMedia('(max-width: 760px)').matches;
    const frame = stage.getBoundingClientRect();
    const left = compact ? 4 : Math.max(4, searchPane.getBoundingClientRect().right - frame.left + 6);
    const top = Math.max(8, districtBar.getBoundingClientRect().bottom - frame.top + 8);
    const popup = focus && !popover.hidden ? popover.getBoundingClientRect() : null;
    const right = popup && !compact ? popup.left - frame.left - 8 : frame.width - 6;
    const bottom = popup && compact ? popup.top - frame.top - 8 : frame.height - (amap ? 26 : 10);
    return { left, right, top, bottom };
  }

  function fit(list, focus = false, requestedZoom) {
    if (!amap || !list.length) return;
    const { left, right, top, bottom } = mapRect(focus);
    const xs = list.map(m => m.coordinate[0]);
    const ys = list.map(m => m.coordinate[1]);
    const west = Math.min(...xs), east = Math.max(...xs), north = Math.max(...ys), south = Math.min(...ys);
    const lat = (north + south) / 2;
    const cos = Math.cos(lat * Math.PI / 180);
    const scale = Math.min(Math.max(130, right - left - 160) / Math.max(.001, east - west),
      Math.max(90, bottom - top - 90) * cos / Math.max(.001, north - south));
    const zoom = requestedZoom ?? Math.max(9, Math.min(13, Math.floor(Math.log2(scale * 360 / 256))));
    const degreesPerPixel = 360 / (256 * 2 ** zoom);
    amap.setZoomAndCenter(zoom, [
      (west + east) / 2 - (left + right - stage.clientWidth) / 2 * degreesPerPixel,
      lat + (top + bottom - stage.clientHeight) / 2 * degreesPerPixel * cos,
    ], true);
    scheduleLayout();
  }

  function close() {
    if (!openMarker) return;
    openMarker.button.setAttribute('aria-expanded', 'false');
    popover.hidden = true;
    openMarker = undefined;
    scheduleLayout();
  }

  function deselect(restoreFocus = false) {
    if (!openMarker) return;
    const marker = openMarker;
    showJobs('');
    if (restoreFocus) marker.button.focus({ preventScroll: true });
  }

  function open(marker) {
    close();
    openMarker = marker;
    marker.button.setAttribute('aria-expanded', 'true');
    info.replaceChildren(marker.template.content.cloneNode(true));
    const nearby = info.querySelector('.nearby');
    const distance = other => Math.hypot((marker.coordinate[0] - other.coordinate[0]) * 102.7,
      (marker.coordinate[1] - other.coordinate[1]) * 111.2);
    const others = markers.filter(other => !other.element.hidden && other !== marker && distance(other) < 4)
      .sort((a, b) => distance(a) - distance(b)).slice(0, 3);
    nearby.hidden = !others.length;
    for (const other of others) {
      const link = document.createElement('button');
      link.type = 'button';
      link.append(other.button.querySelector('.logo').cloneNode(true), other.data.name + ' · ' + distance(other).toFixed(1) + ' km');
      link.onclick = () => showJobs(other.data.employer);
      nearby.querySelector('div').append(link);
    }
    popover.hidden = false;
    info.querySelector('[data-locate]').onclick = () => {
      if (amap) fit([marker], true, 16);
      else setView(Number(marker.data.x) - bounds.width / 6, Number(marker.data.y) - bounds.height / 6, bounds.width / 3, bounds.height / 3);
    };
    info.querySelector('[data-show-employer-jobs]').onclick = () => {
      showList();
      document.querySelector('#results-title').focus({ preventScroll: true });
      document.querySelector('.role-list').scrollTop = 0;
    };
  }

  for (const marker of markers) {
    marker.element.querySelector('.marker-dot').addEventListener('click', () => marker.button.click());
    marker.button.addEventListener('click', () => {
      if (marker.group?.length > 1) return chooseNearby(marker.group);
      if (openMarker === marker) return deselect(true);
      showJobs(marker.data.employer);
      closeButton.focus({ preventScroll: true });
    });
  }
  closeButton.addEventListener('click', () => deselect(true));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openMarker && !event.defaultPrevented && !document.querySelector('dialog[open]')) deselect(true);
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
        if (openMarker) fit([openMarker], true, zoom);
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
  new ResizeObserver(() => {
    if (amap) resetAmapView();
    scheduleLayout();
  }).observe(stage);
  tools.hidden = false;
  new ResizeObserver(() => {
    if (amap && openMarker && popover.offsetHeight && matchMedia('(max-width: 760px)').matches) fit([openMarker], true);
    scheduleLayout();
  }).observe(popover);
  stage.parentElement.querySelector('.map-key').hidden = false;
  setView(...view);

  function resetAmapView() {
    const visible = markers.filter(m => !m.element.hidden);
    if (openMarker) fit([openMarker], true);
    else fit(visible.length ? visible : markers);
    updateAmapButtons();
  }

  function updateAmapButtons() {
    const [min, max] = amap.getZooms();
    tools.querySelector('[data-zoom="in"]').disabled = amap.getZoom() >= max;
    tools.querySelector('[data-zoom="out"]').disabled = amap.getZoom() <= min;
  }

  if (amapContainer && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
    loadAmapBasemap(amapContainer).then((provider) => {
      if (!provider) return;
      amap = provider;
      mapAppearance.addEventListener('change', () => amap.setMapStyle(mapStyle()));
      stage.dataset.basemap = 'amap';
      map.setAttribute('hidden', '');
      amapContainer.removeAttribute('aria-hidden');
      amap.on('click', () => deselect());
      for (const event of ['mapmove', 'moveend', 'zoomchange', 'zoomend', 'resize']) {
        amap.on(event, scheduleLayout);
      }
      amap.on('zoomchange', updateAmapButtons);
      resetAmapView();
      updateAmapButtons();
      scheduleLayout();
    });
  }

  return ({ counts, selected }) => {
    let active;
    const visible = [];
    for (const marker of markers) {
      const { data, element, button } = marker;
      const count = counts.get(data.employer);
      element.hidden = count === undefined;
      if (element.hidden) continue;
      visible.push(data.employer);
      data.count = count;
      const badge = button.querySelector('.pin-count');
      badge.hidden = !count;
      badge.textContent = count || '';
      if (selected === data.employer) active = marker;
      element.classList.toggle('employer-selected', selected === data.employer);
      marker.label = data.name + (count ? '，' + count + ' 条匹配岗位' : '，暂无匹配岗位');
    }
    const key = visible.join('/') + ':' + selected;
    if (active !== openMarker || key !== previousSet) {
      if (active) open(active);
      else close();
    }
    if (active) {
      const jobs = info.querySelector('.employer-jobs');
      jobs.hidden = !Number(active.data.count);
      jobs.querySelector('span').textContent = '查看 ' + active.data.count + ' 条匹配岗位';
    }
    if (key !== previousSet) {
      previousSet = key;
      if (amap) resetAmapView();
      else setView(0, 0, bounds.width, bounds.height);
    }
    stage.parentElement.querySelector('.map-key').textContent = visible.filter(id => counts.get(id)).length + ' 家有岗位 · ' + visible.length + ' 家已定位';
    scheduleLayout();
  };
}
