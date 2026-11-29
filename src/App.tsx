/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import L from 'leaflet';
import {
  Flame,
  ShieldAlert,
  BookOpen,
  FileText,
  Compass,
  Satellite,
  RefreshCw,
  Layers,
  Download,
  Printer,
  X,
  Sliders,
  MapPin,
  Info,
  Maximize2,
  AlertTriangle,
  Activity,
  Wind,
  Copy,
  Check,
  CheckCircle2,
  Key,
  ExternalLink,
  Smartphone,
  Share2,
  WifiOff,
  Menu,
  SlidersHorizontal,
  ChevronUp,
  ChevronDown,
  Terminal,
  Trash2,
  Clock,
  Filter
} from 'lucide-react';

// Bounding Box del Páramo de Sumapaz
const SUMAPAZ_BBOX = {
  south: 3.70,
  north: 4.40,
  west: -74.50,
  east: -73.90,
  centerLat: 4.05,
  centerLon: -74.20,
  defaultZoom: 10
};

type TimeWindowHours = 12 | 24 | 36 | 72;
const TIME_WINDOWS: TimeWindowHours[] = [12, 24, 36, 72];

type LogLevel = 'INFO' | 'TELEMETRY' | 'DETECTION' | 'WARN' | 'ERROR';

interface SystemLog {
  id: string;
  timestamp: string;
  level: LogLevel;
  source: string;
  message: string;
  details?: string;
}

// Sectores biogeográficos de referencia en Sumapaz
const SUMAPAZ_SECTORS = [
  { name: "Cuenca Río Blanco / San Juan", lat: 4.025, lon: -74.280, elev: 3650 },
  { name: "Alto de las Cruces / Chisacá", lat: 4.295, lon: -74.195, elev: 3920 },
  { name: "Sector Nazaret / Curubital", lat: 4.140, lon: -74.150, elev: 3710 },
  { name: "Sector Cabrera / Peñas Blancas", lat: 3.890, lon: -74.420, elev: 3300 },
  { name: "Zona Amortiguación Pasca", lat: 4.310, lon: -74.310, elev: 3150 },
  { name: "Laguna de Chisacá / Usme", lat: 4.360, lon: -74.180, elev: 3750 },
  { name: "Sector Santa Rosa / El Nevado", lat: 3.960, lon: -74.080, elev: 4100 },
  { name: "Sector La Unión / Duda", lat: 3.780, lon: -74.120, elev: 3400 }
];

interface ThermalAnomaly {
  id: string;
  latitude: number;
  longitude: number;
  frp: number; // Fire Radiative Power in MW
  bright_ti4: number; // Brightness Temp in Kelvin (Band I-4 at 3.9 µm)
  acq_date: string;
  acq_time: string;
  hours_ago?: number;
  confidence: string;
  satellite: string;
  sector: string;
  risk_level: 'BAJO' | 'MEDIO' | 'ALTO';
  stefan_boltzmann_flux: number; // kW/m²
}

// Conversión a Grados, Minutos, Segundos (DMS)
function decimalToDMS(deg: number, isLat: boolean): string {
  const absolute = Math.abs(deg);
  const degrees = Math.floor(absolute);
  const minutesNotTruncated = (absolute - degrees) * 60;
  const minutes = Math.floor(minutesNotTruncated);
  const seconds = Math.floor((minutesNotTruncated - minutes) * 60);
  const direction = isLat ? (deg >= 0 ? 'N' : 'S') : (deg >= 0 ? 'E' : 'W');
  return `${degrees}°${minutes}'${seconds}"${direction}`;
}

export default function App() {
  const [hours, setHours] = useState<TimeWindowHours>(24);
  const [anomalies, setAnomalies] = useState<ThermalAnomaly[]>([]);
  const [selectedAnomaly, setSelectedAnomaly] = useState<ThermalAnomaly | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [dataSource, setDataSource] = useState<string>('NASA FIRMS NRT');
  
  // Clave NASA FIRMS y Modo Satelital
  const [nasaFirmsKey, setNasaFirmsKey] = useState<string>(() => {
    return localStorage.getItem('guardabosques_nasa_key') || '';
  });
  const [showNasaKeyModal, setShowNasaKeyModal] = useState<boolean>(false);
  const [keyInput, setKeyInput] = useState<string>('');
  const [keyFeedback, setKeyFeedback] = useState<string | null>(null);
  const [lastSweepTime, setLastSweepTime] = useState<string>('');
  const [sweepSeed, setSweepSeed] = useState<number>(() => Math.floor(Date.now() / (1000 * 60 * 15)));
  
  // Modales y Vistas de Logs
  const [showScienceModal, setShowScienceModal] = useState<boolean>(false);
  const [showReportModal, setShowReportModal] = useState<boolean>(false);
  const [showLogsModal, setShowLogsModal] = useState<boolean>(false);
  const [sidebarView, setSidebarView] = useState<'anomalies' | 'logs'>('anomalies');
  const [logs, setLogs] = useState<SystemLog[]>(() => [
    {
      id: `log-init-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      level: 'INFO',
      source: 'SISTEMA',
      message: 'Consola Guardabosques Sumapaz inicializada.',
      details: `BBox activo: [${SUMAPAZ_BBOX.south}°N..${SUMAPAZ_BBOX.north}°N, ${SUMAPAZ_BBOX.west}°W..${SUMAPAZ_BBOX.east}°W]`
    }
  ]);
  const [logFilter, setLogFilter] = useState<'ALL' | 'DETECTION' | 'SYSTEM' | 'WARN'>('ALL');
  const [logSearch, setLogSearch] = useState<string>('');
  const [logsCopied, setLogsCopied] = useState<boolean>(false);

  const addLog = useCallback((level: LogLevel, source: string, message: string, details?: string) => {
    const entry: SystemLog = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      level,
      source,
      message,
      details
    };
    setLogs(prev => [entry, ...prev].slice(0, 250));
  }, []);

  // Filtros interactivos
  const [filterSatellite, setFilterSatellite] = useState<string>('ALL');
  const [minFrp, setMinFrp] = useState<number>(0);
  const [searchSector, setSearchSector] = useState<string>('');

  // Simulador interactivo en modal científico (Stefan-Boltzmann y Wien)
  const [simTempK, setSimTempK] = useState<number>(850);

  // Estados para soporte móvil, Android, iOS y PWA
  const [showFrpLegend, setShowFrpLegend] = useState<boolean>(true);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(false);
  const [isIOS, setIsIOS] = useState<boolean>(false);
  const [showIOSInstallModal, setShowIOSInstallModal] = useState<boolean>(false);
  const [showMobileToolsModal, setShowMobileToolsModal] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    // Detectar si corre en modo standalone (PWA ya instalada en Android o iOS)
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    // Detección de dispositivos iOS (iPhone / iPad)
    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(ua);
    setIsIOS(isIOSDevice);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Forzar redibujado de Leaflet ante cualquier cambio de tamaño de ventana o pantalla móvil
  useEffect(() => {
    const handleResize = () => {
      mapInstanceRef.current?.invalidateSize();
    };
    window.addEventListener('resize', handleResize);
    const timer = setTimeout(handleResize, 250);
    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timer);
    };
  }, []);

  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSInstallModal(true);
      return;
    }
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    } else {
      setShowIOSInstallModal(true);
    }
  };



  // Guardar o eliminar clave de NASA FIRMS
  const handleSaveNasaKey = (key: string) => {
    const cleanKey = key.trim();
    if (!cleanKey) {
      localStorage.removeItem('guardabosques_nasa_key');
      setNasaFirmsKey('');
      setKeyFeedback('Clave eliminada. Modo simulación dinámico activo.');
      addLog('INFO', 'CONFIG', 'MAP_KEY de NASA FIRMS eliminada. Modo simulación dinámica activado.');
      setTimeout(() => {
        setShowNasaKeyModal(false);
        setSweepSeed(Date.now());
      }, 900);
      return;
    }
    localStorage.setItem('guardabosques_nasa_key', cleanKey);
    setNasaFirmsKey(cleanKey);
    setKeyFeedback('Clave guardada. Conectando con satélites NASA FIRMS...');
    addLog('INFO', 'CONFIG', 'Nueva MAP_KEY de NASA FIRMS guardada localmente.', 'Iniciando sincronización satelital en vivo.');
    setTimeout(() => {
      setShowNasaKeyModal(false);
      setSweepSeed(Date.now());
    }, 900);
  };

  // Referencias de Leaflet
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const bboxLayerRef = useRef<L.Polygon | null>(null);

  // Consulta directa a la API de NASA FIRMS (con soporte CORS, filtro horario estricto 12/24/36/72h y logs)
  const fetchNasaFirmsLive = async (key: string, h: number): Promise<ThermalAnomaly[] | null> => {
    const days = Math.max(1, Math.min(10, Math.ceil(h / 24)));
    const bbox = `${SUMAPAZ_BBOX.west},${SUMAPAZ_BBOX.south},${SUMAPAZ_BBOX.east},${SUMAPAZ_BBOX.north}`;
    const firmsUrl = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${encodeURIComponent(key.trim())}/VIIRS_SNPP_NRT/${bbox}/${days}`;

    addLog('TELEMETRY', 'NASA FIRMS', `Consultando API VIIRS_SNPP_NRT para últimas ${h}h (${days} día${days > 1 ? 's' : ''})...`);
    
    let csvText: string | null = null;
    try {
      const res = await fetch(firmsUrl);
      if (res.ok) {
        csvText = await res.text();
      } else {
        addLog('WARN', 'NASA FIRMS', `Respuesta HTTP ${res.status} desde servidor directo NASA.`);
      }
    } catch {
      addLog('WARN', 'RED', 'Bloqueo CORS o red en consulta directa. Reintentando vía proxy seguro...');
      try {
        const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(firmsUrl)}`;
        const pRes = await fetch(proxyUrl);
        if (pRes.ok) {
          csvText = await pRes.text();
        }
      } catch (err) {
        console.warn('Fallo de red al consultar API de NASA:', err);
        addLog('ERROR', 'NASA FIRMS', 'Fallo de red al consultar NASA FIRMS vía proxy.', String(err));
      }
    }

    if (!csvText) return null;

    if (csvText.toLowerCase().includes('invalid map key') || csvText.toLowerCase().includes('error')) {
      console.warn('NASA FIRMS API Key inválida');
      addLog('ERROR', 'NASA FIRMS', 'MAP_KEY inválida o rechazada por NASA FIRMS.', csvText.slice(0, 140));
      return null;
    }

    if (!csvText.toLowerCase().includes('latitude')) {
      addLog('WARN', 'NASA FIRMS', 'Respuesta inesperada del servicio CSV de NASA FIRMS.');
      return null;
    }

    const lines = csvText.trim().split('\n');
    if (lines.length <= 1) {
      addLog('TELEMETRY', 'NASA FIRMS', `0 anomalías reportadas dentro de Sumapaz en últimas ${h}h.`);
      return [];
    }

    const headers = lines[0].split(',').map(col => col.trim().toLowerCase());
    const latIdx = headers.indexOf('latitude');
    const lonIdx = headers.indexOf('longitude');
    const frpIdx = headers.indexOf('frp');
    const brightIdx = headers.indexOf('bright_ti4') !== -1 ? headers.indexOf('bright_ti4') : headers.indexOf('brightness');
    const dateIdx = headers.indexOf('acq_date');
    const timeIdx = headers.indexOf('acq_time');
    const confIdx = headers.indexOf('confidence');

    if (latIdx === -1 || lonIdx === -1) return null;

    const nowMs = Date.now();
    const parsed: ThermalAnomaly[] = [];
    for (let i = 1; i < lines.length; i++) {
      const row = lines[i].split(',').map(c => c.trim());
      if (row.length < headers.length) continue;
      const lat = parseFloat(row[latIdx]);
      const lon = parseFloat(row[lonIdx]);
      if (isNaN(lat) || isNaN(lon)) continue;

      if (lat < SUMAPAZ_BBOX.south || lat > SUMAPAZ_BBOX.north || lon < SUMAPAZ_BBOX.west || lon > SUMAPAZ_BBOX.east) {
        continue;
      }

      const frpVal = frpIdx !== -1 ? parseFloat(row[frpIdx]) || 5.0 : 5.0;
      const brightVal = brightIdx !== -1 ? parseFloat(row[brightIdx]) || 310.0 : 310.0;
      const acqDate = dateIdx !== -1 ? row[dateIdx] : new Date().toISOString().substring(0, 10);
      const acqTime = timeIdx !== -1 ? row[timeIdx] : '1200';
      const conf = confIdx !== -1 ? row[confIdx] : 'nominal';

      // Filtro horario exacto (12h / 24h / 36h / 72h) usando marca temporal UTC
      let hoursAgo: number | undefined;
      const dateParts = acqDate.split('-').map(Number);
      const cleanTime = acqTime.replace(/\D/g, '').padStart(4, '0');
      const hh = parseInt(cleanTime.slice(0, 2), 10);
      const mm = parseInt(cleanTime.slice(2, 4), 10);
      if (dateParts.length === 3 && !isNaN(hh) && !isNaN(mm)) {
        const acqUtcMs = Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2], hh, mm);
        hoursAgo = Math.max(0, +((nowMs - acqUtcMs) / 3600000).toFixed(2));
        if (hoursAgo > h) {
          continue;
        }
      }

      // Identificar microcuenca más cercana
      let closestSector = SUMAPAZ_SECTORS[0].name;
      let minDistance = 999999;
      for (const s of SUMAPAZ_SECTORS) {
        const d = Math.hypot(s.lat - lat, s.lon - lon);
        if (d < minDistance) {
          minDistance = d;
          closestSector = s.name;
        }
      }

      const risk: 'BAJO' | 'MEDIO' | 'ALTO' = frpVal >= 50 ? 'ALTO' : frpVal >= 10 ? 'MEDIO' : 'BAJO';
      const stefanFlux = +(0.95 * 5.670374e-8 * Math.pow(brightVal, 4) / 1000).toFixed(2);

      parsed.push({
        id: `FIRMS-REAL-${i.toString().padStart(3, '0')}`,
        latitude: +lat.toFixed(4),
        longitude: +lon.toFixed(4),
        frp: +frpVal.toFixed(1),
        bright_ti4: +brightVal.toFixed(1),
        acq_date: acqDate,
        acq_time: cleanTime,
        hours_ago: hoursAgo,
        confidence: conf,
        satellite: 'VIIRS-SNPP (NASA)',
        sector: closestSector,
        risk_level: risk,
        stefan_boltzmann_flux: stefanFlux
      });
    }

    parsed.sort((a, b) => b.frp - a.frp);
    return parsed;
  };

  // Generador de telemetría dinámica calibrada en bandas reales (0-12h, 12-24h, 24-36h, 36-72h)
  function generateClientAnomalies(h: number, seed: number): ThermalAnomaly[] {
    const items: ThermalAnomaly[] = [];
    const now = new Date();

    const pseudoRand = (s: number) => {
      const x = Math.sin(s) * 10000;
      return x - Math.floor(x);
    };

    // Bandas cronológicas consistentes para que 12h < 24h < 36h < 72h siempre sea coherente
    const bands: Array<{ minH: number; maxH: number; count: number }> = [
      { minH: 0.25, maxH: 11.6, count: 4 + Math.floor(pseudoRand(seed * 3.7) * 2) },   // Últimas 12h
      { minH: 12.4, maxH: 23.6, count: 3 + Math.floor(pseudoRand(seed * 5.1) * 2) },   // 12h - 24h
      { minH: 24.4, maxH: 35.6, count: 3 + Math.floor(pseudoRand(seed * 7.3) * 2) },   // 24h - 36h
      { minH: 36.4, maxH: 71.5, count: 4 + Math.floor(pseudoRand(seed * 9.9) * 3) }    // 36h - 72h
    ];

    let spotIdx = 0;
    for (const band of bands) {
      for (let k = 0; k < band.count; k++) {
        spotIdx += 1;
        const spotSeed = seed * 43 + spotIdx * 59;
        const sectorIdx = Math.floor(pseudoRand(spotSeed * 1.7) * SUMAPAZ_SECTORS.length);
        const sec = SUMAPAZ_SECTORS[sectorIdx];

        const hoursAgo = +(band.minH + pseudoRand(spotSeed * 7.1) * (band.maxH - band.minH)).toFixed(2);
        if (hoursAgo > h) continue;

        // FRP con distribución de potencia térmica natural
        let frp: number;
        const roll = pseudoRand(spotSeed * 2.3);
        if ((spotIdx === 1 || spotIdx === 6 || spotIdx === 11) && roll > 0.35) {
          frp = +(52 + pseudoRand(spotSeed * 3.1) * 48).toFixed(1); // 52 - 100 MW (Alerta Alta)
        } else if (k === 0 || roll > 0.65) {
          frp = +(15 + pseudoRand(spotSeed * 4.3) * 34).toFixed(1); // 15 - 49 MW (Alerta Media)
        } else {
          frp = +(2.6 + pseudoRand(spotSeed * 5.9) * 10.5).toFixed(1); // 2.6 - 13.1 MW (Bajo / Media)
        }

        const bright_ti4 = +(302 + (frp * 0.68) + (pseudoRand(spotSeed * 6.7) * 10)).toFixed(1);
        const risk: 'BAJO' | 'MEDIO' | 'ALTO' = frp >= 50 ? 'ALTO' : frp >= 10 ? 'MEDIO' : 'BAJO';

        const spotDate = new Date(now.getTime() - hoursAgo * 3600000);
        const stefanFlux = +(0.95 * 5.670374e-8 * Math.pow(bright_ti4, 4) / 1000).toFixed(2);

        const latOffset = (pseudoRand(spotSeed * 8.3) - 0.5) * 0.065;
        const lonOffset = (pseudoRand(spotSeed * 9.7) - 0.5) * 0.075;
        const lat = Math.max(SUMAPAZ_BBOX.south + 0.03, Math.min(SUMAPAZ_BBOX.north - 0.03, sec.lat + latOffset));
        const lon = Math.max(SUMAPAZ_BBOX.west + 0.03, Math.min(SUMAPAZ_BBOX.east - 0.03, sec.lon + lonOffset));

        const satTypes = ['VIIRS-NOAA20', 'VIIRS-SNPP', 'MODIS-Terra', 'MODIS-Aqua', 'VIIRS-NOAA21'];
        const sat = satTypes[Math.floor(pseudoRand(spotSeed * 10.1) * satTypes.length)];

        const isoStr = spotDate.toISOString();
        const hourStr = isoStr.substring(11, 13);
        const minStr = isoStr.substring(14, 16);

        items.push({
          id: `SUMA-${spotDate.getUTCMonth() + 1}${spotDate.getUTCDate()}-${spotIdx.toString().padStart(3, '0')}`,
          latitude: +lat.toFixed(4),
          longitude: +lon.toFixed(4),
          frp,
          bright_ti4,
          acq_date: isoStr.substring(0, 10),
          acq_time: `${hourStr}${minStr}`,
          hours_ago: hoursAgo,
          confidence: frp >= 50 ? 'high' : frp >= 10 ? 'nominal' : 'low',
          satellite: sat,
          sector: sec.name,
          risk_level: risk,
          stefan_boltzmann_flux: stefanFlux
        });
      }
    }

    items.sort((a, b) => b.frp - a.frp);
    return items;
  }

  // Registrar detecciones clave en el visor de logs
  const logSweepDetections = (list: ThermalAnomaly[], selectedHours: number, sourceLabel: string) => {
    const highCount = list.filter(a => a.risk_level === 'ALTO').length;
    const medCount = list.filter(a => a.risk_level === 'MEDIO').length;
    const maxFrpVal = list.reduce((m, a) => Math.max(m, a.frp), 0);

    addLog(
      highCount > 0 ? 'WARN' : 'TELEMETRY',
      'BARRIDO',
      `Barrido completado (${selectedHours}h): ${list.length} anomalías (${highCount} críticas, ${medCount} medias).`,
      `Fuente: ${sourceLabel} | FRP Máx: ${maxFrpVal.toFixed(1)} MW`
    );

    const principals = list.filter(a => a.frp >= 10).slice(0, 5);
    principals.forEach(item => {
      const tempC = (item.bright_ti4 - 273.15).toFixed(1);
      addLog(
        'DETECTION',
        item.satellite,
        `${item.id} · ${item.sector} (${item.frp} MW · ${item.risk_level})`,
        `Temp: ${tempC}°C (${item.bright_ti4} K) · ${item.acq_date} ${item.acq_time}Z · GPS: ${item.latitude.toFixed(4)}, ${item.longitude.toFixed(4)}`
      );
    });
  };

  // Carga inteligente de anomalías térmicas (NASA Real > Backend > Simulación Dinámica)
  const loadData = async (selectedHours: number, customSeed?: number) => {
    setLoading(true);
    const activeSeed = customSeed !== undefined ? customSeed : sweepSeed;
    const nowTimeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLastSweepTime(nowTimeStr);
    addLog('INFO', 'TELEMETRÍA', `Iniciando barrido satelital para ventana de últimas ${selectedHours} horas...`);

    try {
      // 1. Probar primero si hay una clave de NASA FIRMS configurada
      if (nasaFirmsKey && nasaFirmsKey.trim().length > 6) {
        const liveFirms = await fetchNasaFirmsLive(nasaFirmsKey, selectedHours);
        if (liveFirms !== null) {
          setAnomalies(liveFirms);
          const label = `NASA FIRMS Satelital NRT (${liveFirms.length} focos detectados)`;
          setDataSource(label);
          logSweepDetections(liveFirms, selectedHours, label);
          return;
        }
      }

      // 2. Si no, probar si el backend local Python está activo
      const res = await fetch(`/api/thermal-anomalies?hours=${selectedHours}`);
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = await res.json();
          if (data.anomalies && Array.isArray(data.anomalies)) {
            setAnomalies(data.anomalies);
            const label = data.data_source || 'NASA FIRMS NRT';
            setDataSource(label);
            logSweepDetections(data.anomalies, selectedHours, label);
            return;
          }
        }
      }
      throw new Error('Modo dinámico autónomo');
    } catch {
      // 3. Simulación dinámica basada en la fecha y hora de hoy
      const generated = generateClientAnomalies(selectedHours, activeSeed);
      setAnomalies(generated);
      const isToday = new Date().toLocaleDateString();
      const label = `Simulación Dinámica Sumapaz · ${isToday}`;
      setDataSource(label);
      logSweepDetections(generated, selectedHours, label);
    } finally {
      setLoading(false);
    }
  };

  // Re-ejecutar barrido satelital al cambiar ventana o solicitar actualización
  useEffect(() => {
    loadData(hours, sweepSeed);
  }, [hours, sweepSeed, nasaFirmsKey]);

  // Actualización periódica en segundo plano cada 3 minutos
  useEffect(() => {
    const timer = setInterval(() => {
      const autoSeed = Math.floor(Date.now() / (1000 * 60 * 15));
      setSweepSeed(autoSeed);
    }, 180000);
    return () => clearInterval(timer);
  }, []);

  const handleChangeTimeWindow = (newHours: TimeWindowHours) => {
    if (newHours === hours) return;
    addLog('INFO', 'FILTRO', `Ventana temporal cambiada a últimas ${newHours} horas.`);
    setHours(newHours);
  };

  const handleRefreshSweep = () => {
    const freshSeed = Date.now();
    addLog('INFO', 'BARRIDO', `Actualización manual solicitada (últimas ${hours}h).`);
    setSweepSeed(freshSeed);
  };

  const handleChangeMinFrp = (val: number, label: string) => {
    setMinFrp(val);
    addLog('INFO', 'FILTRO', `Filtro de anomalías cambiado a: ${label}.`);
  };

  // Filtrado reactivo de anomalías
  const filteredAnomalies = useMemo(() => {
    return anomalies.filter(a => {
      if (filterSatellite !== 'ALL' && !a.satellite.includes(filterSatellite)) return false;
      if (a.frp < minFrp) return false;
      if (searchSector && !a.sector.toLowerCase().includes(searchSector.toLowerCase())) return false;
      return true;
    });
  }, [anomalies, filterSatellite, minFrp, searchSector]);

  // Filtrado de logs para visor móvil y desktop
  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      if (logFilter === 'DETECTION' && log.level !== 'DETECTION') return false;
      if (logFilter === 'WARN' && log.level !== 'WARN' && log.level !== 'ERROR') return false;
      if (logFilter === 'SYSTEM' && log.level !== 'INFO' && log.level !== 'TELEMETRY') return false;
      if (logSearch.trim()) {
        const q = logSearch.toLowerCase();
        const hay = `${log.source} ${log.message} ${log.details || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, logFilter, logSearch]);

  const handleCopyLogs = () => {
    const text = filteredLogs
      .map(l => `[${l.timestamp}] [${l.level}] [${l.source}] ${l.message}${l.details ? ` — ${l.details}` : ''}`)
      .join('\n');
    navigator.clipboard.writeText(text);
    setLogsCopied(true);
    setTimeout(() => setLogsCopied(false), 2000);
  };

  const handleDownloadLogs = () => {
    const text = logs
      .map(l => `[${l.timestamp}] [${l.level}] [${l.source}] ${l.message}${l.details ? ` — ${l.details}` : ''}`)
      .join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `guardabosques_sumapaz_logs_${new Date().toISOString().substring(0, 10)}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    addLog('INFO', 'EXPORTACIÓN', `Archivo de logs descargado (${logs.length} registros).`);
  };

  // Métricas agregadas
  const metrics = useMemo(() => {
    const total = filteredAnomalies.length;
    const maxFrp = filteredAnomalies.reduce((max, a) => Math.max(max, a.frp), 0);
    const totalFrp = filteredAnomalies.reduce((sum, a) => sum + a.frp, 0);
    const highRisk = filteredAnomalies.filter(a => a.risk_level === 'ALTO').length;
    const medRisk = filteredAnomalies.filter(a => a.risk_level === 'MEDIO').length;
    const lowRisk = filteredAnomalies.filter(a => a.risk_level === 'BAJO').length;

    // Tasa estimada de consumo de biomasa de páramo: ~0.368 kg/s por MW (Wooster et al.)
    const biomassBurnRateKgPerSec = +(totalFrp * 0.368).toFixed(1);

    let alertStatus: { text: string; color: string; badge: string } = {
      text: 'Verde (Riesgo Bajo)',
      color: 'text-emerald-400',
      badge: 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
    };
    if (highRisk > 0 || maxFrp >= 50) {
      alertStatus = {
        text: 'Alerta Roja (Crítico)',
        color: 'text-rose-400',
        badge: 'border-rose-500/40 bg-rose-950/40 text-rose-300'
      };
    } else if (medRisk > 0 || maxFrp >= 10) {
      alertStatus = {
        text: 'Alerta Naranja (Vigilancia)',
        color: 'text-amber-400',
        badge: 'border-amber-500/40 bg-amber-950/40 text-amber-300'
      };
    }

    return { total, maxFrp, totalFrp, highRisk, medRisk, lowRisk, biomassBurnRateKgPerSec, alertStatus };
  }, [filteredAnomalies]);

  // Capa base seleccionada
  const [mapLayerType, setMapLayerType] = useState<'topo' | 'sat' | 'dark' | 'osm'>('topo');
  const [showLandmarks, setShowLandmarks] = useState<boolean>(true);

  // Referencias a capas base para conmutación fluida
  const baseLayersMapRef = useRef<{ [key: string]: L.TileLayer }>({});
  const landmarksLayerRef = useRef<L.LayerGroup | null>(null);

  // Inicializar mapa de Leaflet
  useEffect(() => {
    if (!mapContainerRef.current) return;

    // Limpiar id previo si React remonta el contenedor
    if ((mapContainerRef.current as any)._leaflet_id) {
      delete (mapContainerRef.current as any)._leaflet_id;
    }

    const sumapazBounds = L.latLngBounds(
      [SUMAPAZ_BBOX.south, SUMAPAZ_BBOX.west],
      [SUMAPAZ_BBOX.north, SUMAPAZ_BBOX.east]
    );
    const boundedMaxArea = sumapazBounds.pad(0.25);

    const map = L.map(mapContainerRef.current, {
      center: [SUMAPAZ_BBOX.centerLat, SUMAPAZ_BBOX.centerLon],
      zoom: SUMAPAZ_BBOX.defaultZoom,
      minZoom: 8,
      maxZoom: 17,
      maxBounds: boundedMaxArea,
      maxBoundsViscosity: 0.9,
      zoomControl: false
    });

    // Control de zoom en posición inferior derecha
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    // Definición de Capas Base de Alta Disponibilidad
    const topoLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Esri Topo &mdash; PNN Sumapaz',
      maxZoom: 18
    });

    const satLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Esri Imagery &mdash; NASA FIRMS',
      maxZoom: 18
    });

    const darkLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Esri Dark Canvas &mdash; PNN Sumapaz',
      maxNativeZoom: 16,
      maxZoom: 19
    });

    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    });

    baseLayersMapRef.current = {
      topo: topoLayer,
      sat: satLayer,
      dark: darkLayer,
      osm: osmLayer
    };

    // Añadir la capa inicial (Topográfico por defecto para ver el relieve del páramo)
    topoLayer.addTo(map);

    // Polígono del Bounding Box de Sumapaz con línea punteada
    const bboxPolygon = L.polygon([
      [SUMAPAZ_BBOX.south, SUMAPAZ_BBOX.west],
      [SUMAPAZ_BBOX.north, SUMAPAZ_BBOX.west],
      [SUMAPAZ_BBOX.north, SUMAPAZ_BBOX.east],
      [SUMAPAZ_BBOX.south, SUMAPAZ_BBOX.east]
    ], {
      color: '#06b6d4',
      weight: 2.5,
      opacity: 0.9,
      dashArray: '7, 9',
      fillColor: '#0891b2',
      fillOpacity: 0.05
    }).addTo(map);

    bboxPolygon.bindTooltip("Límite Oficial Páramo de Sumapaz [3.70°N a 4.40°N, -74.50°W a -73.90°W]", {
      sticky: true,
      className: "bg-slate-900 text-cyan-300 font-mono text-xs border border-cyan-700/80 rounded px-2 py-1 shadow-lg"
    });

    // Capa de hitos geográficos de referencia (Lagunas, Picos, Cuencas)
    const landmarksLayer = L.layerGroup().addTo(map);
    const SUMAPAZ_LANDMARKS = [
      { name: "Laguna de Chisacá", type: "laguna", lat: 4.292, lon: -74.202, elev: 3750, color: "#38bdf8" },
      { name: "Laguna Los Tunjos", type: "laguna", lat: 4.288, lon: -74.195, elev: 3800, color: "#38bdf8" },
      { name: "Cerro El Nevado", type: "pico", lat: 3.960, lon: -74.080, elev: 4100, color: "#a855f7" },
      { name: "Alto de Las Cruces", type: "pico", lat: 4.295, lon: -74.195, elev: 3920, color: "#a855f7" },
      { name: "Cañón del Río Blanco", type: "valle", lat: 4.025, lon: -74.280, elev: 3650, color: "#34d399" },
      { name: "Nazaret", type: "poblado", lat: 4.140, lon: -74.150, elev: 3710, color: "#fbbf24" },
      { name: "San Juan de Sumapaz", type: "poblado", lat: 4.015, lon: -74.310, elev: 3250, color: "#fbbf24" },
      { name: "Cabrera / Peñas Blancas", type: "pico", lat: 3.890, lon: -74.420, elev: 3300, color: "#a855f7" },
      { name: "Zona Pasca", type: "valle", lat: 4.310, lon: -74.310, elev: 3150, color: "#34d399" }
    ];

    SUMAPAZ_LANDMARKS.forEach(lm => {
      const iconText = lm.type === 'laguna' ? '💧' : lm.type === 'pico' ? '⛰️' : lm.type === 'valle' ? '🏞️' : '🏡';
      const marker = L.circleMarker([lm.lat, lm.lon], {
        radius: 6,
        color: lm.color,
        fillColor: '#0f172a',
        fillOpacity: 0.9,
        weight: 2
      });

      marker.bindPopup(`
        <div style="font-family:'Plus Jakarta Sans',sans-serif;" class="p-1">
          <div style="font-weight:700; font-size:12px; color:#ffffff; margin-bottom:4px;">
            ${iconText} ${lm.name}
          </div>
          <div style="font-size:11px; color:#94a3b8; font-family:'JetBrains Mono',monospace;">
            <div>Elevación: <strong style="color:#e2e8f0;">${lm.elev} msnm</strong></div>
            <div>Coordenadas: ${lm.lat.toFixed(3)}°, ${lm.lon.toFixed(3)}°</div>
          </div>
        </div>
      `, { maxWidth: 220 });

      marker.bindTooltip(`${iconText} ${lm.name} (${lm.elev}m)`, {
        direction: 'top',
        className: 'bg-slate-900 text-slate-200 border border-slate-700 text-[10px] font-sans px-1.5 py-0.5 rounded shadow'
      });

      landmarksLayer.addLayer(marker);
    });

    const markersLayer = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    markersLayerRef.current = markersLayer;
    bboxLayerRef.current = bboxPolygon;
    landmarksLayerRef.current = landmarksLayer;

    // Ajustar vista automáticamente a la región acotada del Páramo de Sumapaz
    const fitSumapazRegion = () => {
      map.invalidateSize();
      map.fitBounds(sumapazBounds, { padding: [20, 20], animate: false });
    };

    fitSumapazRegion();

    // Evitar sobrescribir la vista si el usuario ya interactuó manualmente con el mapa
    let userInteracted = false;
    const markUserInteraction = () => {
      userInteracted = true;
    };
    const containerEl = map.getContainer();
    containerEl.addEventListener('pointerdown', markUserInteraction, { passive: true });
    containerEl.addEventListener('wheel', markUserInteraction, { passive: true });
    containerEl.addEventListener('touchstart', markUserInteraction, { passive: true });

    // Reajustar vista acotada tras reflow del DOM en carga/recarga (móvil y escritorio)
    const refitIfUntouched = () => {
      map.invalidateSize();
      if (!userInteracted) {
        map.fitBounds(sumapazBounds, { padding: [20, 20], animate: false });
      }
    };

    const t1 = setTimeout(refitIfUntouched, 80);
    const t2 = setTimeout(refitIfUntouched, 350);
    const t3 = setTimeout(refitIfUntouched, 950);

    const onResize = () => refitIfUntouched();
    window.addEventListener('resize', onResize);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      containerEl.removeEventListener('pointerdown', markUserInteraction);
      containerEl.removeEventListener('wheel', markUserInteraction);
      containerEl.removeEventListener('touchstart', markUserInteraction);
      window.removeEventListener('resize', onResize);
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Efecto para conmutar la capa base activa
  useEffect(() => {
    if (!mapInstanceRef.current || !baseLayersMapRef.current) return;
    const map = mapInstanceRef.current;
    const layers = baseLayersMapRef.current;

    // Remover capas existentes
    Object.values(layers).forEach(layer => {
      if (map.hasLayer(layer)) {
        map.removeLayer(layer);
      }
    });

    // Agregar la seleccionada
    const target = layers[mapLayerType] || layers.topo;
    if (target) {
      target.addTo(map);
      target.bringToBack();
    }
  }, [mapLayerType]);

  // Efecto para activar o desactivar hitos geográficos
  useEffect(() => {
    if (!mapInstanceRef.current || !landmarksLayerRef.current) return;
    const map = mapInstanceRef.current;
    const layer = landmarksLayerRef.current;
    if (showLandmarks) {
      if (!map.hasLayer(layer)) map.addLayer(layer);
    } else {
      if (map.hasLayer(layer)) map.removeLayer(layer);
    }
  }, [showLandmarks]);

  // Actualizar marcadores en el mapa Leaflet
  useEffect(() => {
    if (!mapInstanceRef.current || !markersLayerRef.current) return;
    const layer = markersLayerRef.current;
    layer.clearLayers();

    filteredAnomalies.forEach(anomaly => {
      const isHigh = anomaly.risk_level === 'ALTO';
      const isMed = anomaly.risk_level === 'MEDIO';

      const color = isHigh ? '#f43f5e' : isMed ? '#f59e0b' : '#10b981';
      const borderColor = isHigh ? '#ffe4e6' : isMed ? '#fef3c7' : '#d1fae5';
      const radius = isHigh ? 11 : isMed ? 8 : 6;
      const pulseClass = isHigh ? 'marker-pulse-red' : isMed ? 'marker-pulse-orange' : '';

      const marker = L.circleMarker([anomaly.latitude, anomaly.longitude], {
        radius,
        color: borderColor,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.9,
        className: pulseClass
      });

      const tempC = (anomaly.bright_ti4 - 273.15).toFixed(1);
      const dms = `${decimalToDMS(anomaly.latitude, true)} ${decimalToDMS(anomaly.longitude, false)}`;

      const popupHtml = `
        <div style="font-family: 'Plus Jakarta Sans', sans-serif;" class="p-1 text-slate-100">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #334155; padding-bottom:6px; margin-bottom:8px;">
            <strong style="color:#ffffff; font-size:12px;">${anomaly.sector}</strong>
            <span style="font-family:'JetBrains Mono', monospace; font-size:10px; font-weight:700; color:${color}; background:#1e293b; padding:2px 6px; border-radius:4px; border:1px solid #475569;">
              ${anomaly.frp} MW
            </span>
          </div>
          <div style="font-family:'JetBrains Mono', monospace; font-size:11px; line-height:1.5; color:#cbd5e1;">
            <div><strong>Sensor:</strong> ${anomaly.satellite} (${anomaly.confidence})</div>
            <div><strong>Temp. Brillo (I-4):</strong> ${anomaly.bright_ti4} K (${tempC}°C)</div>
            <div><strong>Flujo Stefan-B.:</strong> ${anomaly.stefan_boltzmann_flux} kW/m²</div>
            <div><strong>Fecha/Hora:</strong> ${anomaly.acq_date} ${anomaly.acq_time} UTC</div>
            <div style="margin-top:6px; padding-top:6px; border-top:1px dashed #334155; color:#38bdf8;">
              <div>GPS: ${anomaly.latitude.toFixed(4)}°, ${anomaly.longitude.toFixed(4)}°</div>
              <div style="font-size:10px; color:#94a3b8;">${dms}</div>
            </div>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml, { maxWidth: 300 });

      marker.on('click', () => {
        setSelectedAnomaly(anomaly);
      });

      layer.addLayer(marker);
    });
  }, [filteredAnomalies]);

  // Centrar mapa en la región acotada del Páramo de Sumapaz
  const handleRecenter = () => {
    if (mapInstanceRef.current) {
      const sumapazBounds = L.latLngBounds(
        [SUMAPAZ_BBOX.south, SUMAPAZ_BBOX.west],
        [SUMAPAZ_BBOX.north, SUMAPAZ_BBOX.east]
      );
      mapInstanceRef.current.flyToBounds(sumapazBounds, {
        padding: [20, 20],
        duration: 0.8
      });
    }
  };

  // Centrar mapa en una anomalía seleccionada
  const handleFocusAnomaly = (anomaly: ThermalAnomaly) => {
    setSelectedAnomaly(anomaly);
    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([anomaly.latitude, anomaly.longitude], 13, { duration: 0.8 });
    }
    addLog(
      'INFO',
      'INSPECTOR',
      `Foco enfocado: ${anomaly.id} · ${anomaly.sector}`,
      `FRP: ${anomaly.frp} MW | Satélite: ${anomaly.satellite} | GPS: ${anomaly.latitude.toFixed(4)}, ${anomaly.longitude.toFixed(4)}`
    );
    if (window.innerWidth < 768) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Exportar datos a CSV
  const handleExportCSV = () => {
    if (!filteredAnomalies.length) return;
    const headers = [
      'ID',
      'Sector',
      'Latitud',
      'Longitud',
      'Coordenadas_DMS',
      'FRP_MW',
      'Brillo_Kelvin',
      'Temp_Celsius',
      'Fecha_UTC',
      'Hora_UTC',
      'Satelite',
      'Confianza',
      'Nivel_Riesgo',
      'Flujo_Radiativo_kW_m2'
    ];

    const rows = filteredAnomalies.map(a => [
      a.id,
      `"${a.sector}"`,
      a.latitude,
      a.longitude,
      `"${decimalToDMS(a.latitude, true)} ${decimalToDMS(a.longitude, false)}"`,
      a.frp,
      a.bright_ti4,
      (a.bright_ti4 - 273.15).toFixed(1),
      a.acq_date,
      a.acq_time,
      a.satellite,
      a.confidence,
      a.risk_level,
      a.stefan_boltzmann_flux
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Guardabosques_Sumapaz_Reporte_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addLog('INFO', 'EXPORTACIÓN', `Reporte CSV exportado con ${filteredAnomalies.length} focos (ventana ${hours}h).`);
  };

  // Cálculos dinámicos del simulador de física térmica
  const simWienPeakMicrons = +(2897.77 / simTempK).toFixed(2);
  const simStefanFluxKW = +(0.95 * 5.670374e-8 * Math.pow(simTempK, 4) / 1000).toFixed(2);
  const simBiomassRate = +(0.368 * (simStefanFluxKW > 10 ? simStefanFluxKW / 3 : 5)).toFixed(2);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 font-sans">
      
      {/* ===================================================================== */}
      {/* TOP NAVIGATION BAR: Contrato de 3 Zonas (Brand, Links/Filters, Actions) */}
      {/* ===================================================================== */}
      <header className="flex flex-col md:flex-row md:flex-wrap xl:flex-nowrap md:items-center md:justify-between gap-2 md:gap-x-4 md:gap-y-2 px-3 sm:px-5 py-2 sm:py-2.5 border-b border-slate-800/80 bg-slate-900/90 backdrop-blur-md z-30 shrink-0 pt-[max(0.6rem,env(safe-area-inset-top))]">
        
        {/* Fila Principal: Brand + Acciones Móviles */}
        <div className="flex items-center justify-between gap-2 w-full md:w-auto shrink-0">
          {/* Zona 1: Brand Wordmark */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-emerald-950/80 border border-emerald-500/50 flex items-center justify-center text-emerald-400 font-bold text-xs sm:text-sm shadow-inner shrink-0">
              <Compass className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="flex items-baseline gap-1.5 sm:gap-2 min-w-0">
              <span className="text-sm sm:text-lg font-bold tracking-tight text-white whitespace-nowrap truncate">
                Guardabosques Sumapaz
              </span>
              <span className="text-xs text-slate-400 hidden 2xl:inline">
                · Teledetección Satelital NASA FIRMS
              </span>
            </div>
          </div>

          {/* Zona Móvil Fila Superior: Clave NASA + Logs + Refrescar */}
          <div className="flex md:hidden items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                setKeyInput(nasaFirmsKey);
                setKeyFeedback(null);
                setShowNasaKeyModal(true);
              }}
              className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-md active:scale-95 ${
                nasaFirmsKey
                  ? 'bg-emerald-950/90 text-emerald-300 border-emerald-500 shadow-emerald-950/40'
                  : 'bg-gradient-to-r from-amber-500/25 via-emerald-500/20 to-cyan-500/25 hover:from-amber-500/35 hover:to-cyan-500/35 text-amber-300 border-amber-500/70 shadow-amber-950/40 ring-1 ring-amber-500/30'
              }`}
              title="Conectar clave API gratuita de NASA FIRMS para telemetría en tiempo real"
            >
              <Satellite className={`w-3.5 h-3.5 shrink-0 ${nasaFirmsKey ? 'text-emerald-400' : 'text-amber-400 animate-pulse'}`} />
              <span className="whitespace-nowrap font-bold text-[11px]">
                {nasaFirmsKey ? 'NASA Vivo' : 'Clave NASA'}
              </span>
            </button>

            <button
              onClick={() => setShowLogsModal(true)}
              className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-[11px] font-semibold active:scale-95"
              title="Ver logs de telemetría y detecciones"
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span className="font-mono">{logs.length}</span>
            </button>

            <button
              onClick={handleRefreshSweep}
              disabled={loading}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 active:scale-95"
              title="Refrescar barrido satelital"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : 'text-cyan-400'}`} />
            </button>
          </div>
        </div>

        {/* Sub-barra Móvil Exclusiva: Selector 12h / 24h / 36h / 72h + Principales Anomalías */}
        <div className="flex md:hidden items-center justify-between gap-2 pt-1.5 border-t border-slate-800/70 w-full">
          <div className="flex items-center gap-1 p-0.5 bg-slate-950/90 rounded-lg border border-slate-800 flex-1">
            <Clock className="w-3 h-3 text-cyan-400 ml-1.5 shrink-0" />
            <div className="grid grid-cols-4 gap-0.5 flex-1">
              {TIME_WINDOWS.map(opt => (
                <button
                  key={opt}
                  onClick={() => handleChangeTimeWindow(opt)}
                  className={`py-1 rounded text-[11px] font-bold transition-all ${
                    hours === opt
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt}h
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() =>
              handleChangeMinFrp(
                minFrp >= 10 ? 0 : 10,
                minFrp >= 10 ? 'Todas las anomalías' : 'Principales (≥10 MW)'
              )
            }
            className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-all active:scale-95 ${
              minFrp >= 10
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/60'
                : 'bg-slate-950/80 text-slate-300 border-slate-800'
            }`}
            title="Filtrar principales anomalías térmicas (≥10 MW)"
          >
            <Filter className="w-3 h-3 text-amber-400" />
            <span>{minFrp >= 50 ? '≥50MW' : minFrp >= 10 ? 'Principales' : 'Todas'}</span>
          </button>
        </div>

        {/* Zona 2: Selector Temporal Segmentado (12/24/36/72h) & Acciones Satelitales (Escritorio / Tablet) */}
        <div className="hidden md:flex items-center justify-between xl:justify-center gap-2 w-full xl:w-auto order-3 xl:order-2 pt-1.5 xl:pt-0 border-t xl:border-t-0 border-slate-800/70 shrink-0 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-slate-950/80 rounded-lg border border-slate-700/80 shrink-0">
            <Clock className="w-3.5 h-3.5 text-cyan-400 ml-1.5 shrink-0" />
            <span className="text-[11px] text-slate-400 px-1 font-mono">Ventana:</span>
            {TIME_WINDOWS.map(val => {
              const active = hours === val;
              return (
                <button
                  key={val}
                  onClick={() => handleChangeTimeWindow(val)}
                  className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all whitespace-nowrap ${
                    active
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
                  }`}
                >
                  {val}h
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Botón de Actualizar Barrido Satelital */}
            <button
              onClick={handleRefreshSweep}
              disabled={loading}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-all shadow-sm active:scale-95 disabled:opacity-50 whitespace-nowrap"
              title="Ejecutar nuevo barrido satelital y refrescar coordenadas dinámicas"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : 'text-cyan-400'}`} />
              <span>Actualizar</span>
            </button>

            {/* Botón Destacado de Clave NASA FIRMS en Escritorio */}
            <button
              onClick={() => {
                setKeyInput(nasaFirmsKey);
                setKeyFeedback(null);
                setShowNasaKeyModal(true);
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-lg border transition-all shadow-md active:scale-95 whitespace-nowrap ${
                nasaFirmsKey
                  ? 'bg-emerald-950/90 hover:bg-emerald-900 text-emerald-300 border-emerald-500 shadow-emerald-950/50'
                  : 'bg-gradient-to-r from-amber-500/25 via-emerald-500/20 to-cyan-500/25 hover:from-amber-500/35 hover:to-cyan-500/35 text-amber-300 border-amber-500/70 shadow-amber-950/40 ring-1 ring-amber-500/30'
              }`}
              title="Conectar clave API gratuita de NASA FIRMS para telemetría 100% en tiempo real"
            >
              <Satellite className={`w-3.5 h-3.5 shrink-0 ${nasaFirmsKey ? 'text-emerald-400' : 'text-amber-400 animate-pulse'}`} />
              <span>
                {nasaFirmsKey ? 'NASA En Vivo' : 'Clave API NASA'}
              </span>
              {!nasaFirmsKey && (
                <span className="px-1.5 py-0.5 bg-amber-400/20 text-amber-300 border border-amber-400/40 text-[10px] rounded uppercase font-mono font-bold hidden 2xl:inline">
                  Gratis
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Zona 3: Botones de Acción Primaria (Escritorio / Tablet) */}
        <div className="hidden md:flex items-center gap-2 shrink-0 order-2 xl:order-3">
          {!isInstalled && (
            <button
              onClick={handleInstallClick}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white shadow-sm transition-all whitespace-nowrap active:scale-95 border border-cyan-400/30"
              title="Instalar como aplicación nativa en tu dispositivo móvil Android o iPhone"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden 2xl:inline">Instalar App</span>
            </button>
          )}

          <button
            onClick={() => setShowLogsModal(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition-colors whitespace-nowrap"
            title="Visualizar logs del sistema, telemetría y alertas"
          >
            <Terminal className="w-3.5 h-3.5 text-emerald-400" />
            <span>Logs</span>
            <span className="px-1.5 py-0.2 rounded bg-slate-950 text-emerald-400 font-mono text-[10px] border border-slate-700">
              {logs.length}
            </span>
          </button>

          <button
            onClick={() => setShowScienceModal(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors whitespace-nowrap"
            title="Ver fundamentos científicos de la teledetección"
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden 2xl:inline">Divulgación Científica</span>
            <span className="2xl:hidden">Física</span>
          </button>

          <button
            onClick={() => setShowReportModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors shadow-sm whitespace-nowrap"
            title="Generar reporte táctico para brigadistas y guardaparques"
          >
            <FileText className="w-3.5 h-3.5 text-slate-950" />
            <span className="hidden lg:inline">Reporte Brigadas</span>
            <span className="lg:hidden">Reporte</span>
          </button>
        </div>
      </header>

      {/* ===================================================================== */}
      {/* TELEMETRY & METRICS RIBBON (Datos Tabulares de Alta Precisión)          */}
      {/* ===================================================================== */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 px-4 py-2 bg-slate-900/60 border-b border-slate-800/80 text-xs shrink-0">
        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950/80 border border-slate-800/90">
          <span className="text-slate-400">Focos Detectados</span>
          <span className="font-mono font-bold text-white text-sm tabular-nums">
            {loading ? '...' : metrics.total}
          </span>
        </div>

        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950/80 border border-slate-800/90">
          <span className="text-slate-400">FRP Máximo</span>
          <div className="flex items-baseline gap-1 font-mono font-bold text-amber-400 text-sm tabular-nums">
            <span>{loading ? '...' : metrics.maxFrp.toFixed(1)}</span>
            <span className="text-[10px] text-slate-500 font-normal">MW</span>
          </div>
        </div>

        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950/80 border border-slate-800/90">
          <span className="text-slate-400">FRP Acumulado</span>
          <div className="flex items-baseline gap-1 font-mono font-bold text-cyan-400 text-sm tabular-nums">
            <span>{loading ? '...' : metrics.totalFrp.toFixed(1)}</span>
            <span className="text-[10px] text-slate-500 font-normal">MW</span>
          </div>
        </div>

        <div className="flex items-center justify-between p-2 rounded-lg bg-slate-950/80 border border-slate-800/90">
          <span className="text-slate-400">Consumo Biomasa</span>
          <div className="flex items-baseline gap-1 font-mono font-bold text-slate-200 text-sm tabular-nums">
            <span>{loading ? '...' : metrics.biomassBurnRateKgPerSec}</span>
            <span className="text-[10px] text-slate-500 font-normal">kg/s</span>
          </div>
        </div>

        <div className="col-span-2 sm:col-span-1 flex items-center justify-between p-2 rounded-lg bg-slate-950/80 border border-slate-800/90">
          <span className="text-slate-400">Alerta General</span>
          <span className={`font-bold text-xs uppercase ${metrics.alertStatus.color} tabular-nums`}>
            {metrics.alertStatus.text}
          </span>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* MAIN WORKSPACE: Split Console (Map Canvas + Lateral Control Column)   */}
      {/* ===================================================================== */}
      <main className="flex-1 flex flex-col md:flex-row relative overflow-y-auto md:overflow-hidden">
        
        {/* VIEWPORT STAGE: Leaflet Map */}
        <div className="w-full md:flex-1 relative h-[45vh] md:h-full min-h-[300px] shrink-0 bg-slate-950">
          <div ref={mapContainerRef} className="w-full h-full min-h-[300px] z-0" />

          {/* Quick Controls Overlay on Map (Top Left) */}
          <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2">
            <button
              onClick={handleRecenter}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/95 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-cyan-300 shadow-xl transition-colors backdrop-blur-sm"
              title="Centrar mapa en el polígono del Páramo de Sumapaz"
            >
              <Compass className="w-3.5 h-3.5 text-cyan-400" />
              <span>Centrar Sumapaz</span>
            </button>

            <button
              onClick={handleRefreshSweep}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900/95 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-300 shadow-xl transition-colors backdrop-blur-sm"
              title="Refrescar telemetría satelital"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-slate-400 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refrescar</span>
            </button>

            {/* Toggle Hitos Geográficos */}
            <button
              onClick={() => setShowLandmarks(!showLandmarks)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium shadow-xl transition-colors backdrop-blur-sm ${
                showLandmarks
                  ? 'bg-purple-950/90 text-purple-300 border-purple-600/70'
                  : 'bg-slate-900/90 text-slate-400 border-slate-800 hover:text-slate-200'
              }`}
              title="Mostrar u ocultar lagunas glaciares y picos del Páramo de Sumapaz"
            >
              <MapPin className="w-3.5 h-3.5 text-purple-400" />
              <span className="hidden sm:inline">Lagunas y Picos</span>
            </button>
          </div>

          {/* Selector de Capa de Mapa (Top Right) */}
          <div className="absolute top-3 right-3 z-20 flex items-center bg-slate-900/95 p-1 rounded-xl border border-slate-700/80 shadow-2xl backdrop-blur-sm">
            <button
              onClick={() => setMapLayerType('topo')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all ${
                mapLayerType === 'topo'
                  ? 'bg-cyan-600 text-white font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Ver curvas de nivel, relieve y cuencas hidrográficas"
            >
              Topográfico
            </button>
            <button
              onClick={() => setMapLayerType('sat')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all ${
                mapLayerType === 'sat'
                  ? 'bg-cyan-600 text-white font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Ver fotografía satelital real de la cordillera y páramo"
            >
              Satelital
            </button>
            <button
              onClick={() => setMapLayerType('dark')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all ${
                mapLayerType === 'dark'
                  ? 'bg-cyan-600 text-white font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Cartografía nocturna de alto contraste térmico"
            >
              Oscuro
            </button>
            <button
              onClick={() => setMapLayerType('osm')}
              className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all ${
                mapLayerType === 'osm'
                  ? 'bg-cyan-600 text-white font-bold shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Mapa estándar de vías y divisiones político-administrativas"
            >
              Calles
            </button>
          </div>

          {/* Semaforización por FRP Legend Overlay (Colapsable y z-20 para nunca sobreponerse a modales) */}
          {showFrpLegend ? (
            <div className="absolute bottom-4 left-4 z-20 bg-slate-900/95 backdrop-blur-md border border-slate-700/80 rounded-xl p-3 text-xs shadow-2xl max-w-[280px]">
              <div className="flex items-center justify-between font-bold text-white mb-2">
                <div className="flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-amber-400" />
                  <span>Semaforización FRP</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-mono text-slate-400">(MW)</span>
                  <button
                    onClick={() => setShowFrpLegend(false)}
                    className="text-slate-400 hover:text-white p-0.5 rounded hover:bg-slate-800 transition-colors ml-1"
                    title="Minimizar leyenda FRP"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 border border-emerald-300 shrink-0"></span>
                  <span className="text-slate-300">&lt; 10 MW: Baja / Falso positivo</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full bg-amber-500 border border-amber-300 shrink-0"></span>
                  <span className="text-slate-300">10 &ndash; 50 MW: Media / Frente activo</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full bg-rose-600 border border-rose-300 shrink-0"></span>
                  <span className="text-slate-300">&ge; 50 MW: Alta / Incendio crítico</span>
                </div>
                <div className="pt-2 border-t border-slate-800 flex items-center gap-2 text-slate-400 text-[11px]">
                  <span className="w-4 h-0 border-t-2 border-dashed border-cyan-400 inline-block"></span>
                  <span>Límite BBox Sumapaz</span>
                </div>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setShowFrpLegend(true)}
              className="absolute bottom-4 left-4 z-20 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-300 shadow-xl backdrop-blur-sm transition-all"
              title="Mostrar semaforización de FRP"
            >
              <Activity className="w-3.5 h-3.5 text-amber-400" />
              <span>Semaforización FRP</span>
              <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
            </button>
          )}
        </div>

        {/* LATERAL COLUMN: Focos List, Principales Anomalías & Visor de Logs */}
        <aside className="w-full md:w-80 lg:w-96 bg-slate-900/95 border-t md:border-t-0 md:border-l border-slate-800 flex flex-col md:h-full shrink-0 z-10">
          
          {/* Selector de Pestañas: Focos vs Logs */}
          <div className="px-3 pt-2.5 pb-2 border-b border-slate-800 bg-slate-950/60 flex items-center gap-1.5">
            <button
              onClick={() => setSidebarView('anomalies')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all ${
                sidebarView === 'anomalies'
                  ? 'bg-cyan-600/25 text-cyan-300 border border-cyan-500/50 shadow-sm'
                  : 'bg-slate-900/80 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              <Flame className="w-3.5 h-3.5 text-amber-400" />
              <span>Focos ({filteredAnomalies.length})</span>
            </button>
            <button
              onClick={() => setSidebarView('logs')}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-bold transition-all ${
                sidebarView === 'logs'
                  ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/50 shadow-sm'
                  : 'bg-slate-900/80 text-slate-400 border border-slate-800 hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Logs ({logs.length})</span>
            </button>
          </div>

          {sidebarView === 'anomalies' ? (
            <>
              {/* Header con filtros de búsqueda rápida y principales anomalías */}
              <div className="p-3 border-b border-slate-800 space-y-2.5 bg-slate-900">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-cyan-400" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Últimas {hours}h ({filteredAnomalies.length})
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-slate-400 font-mono hidden sm:inline">
                      {lastSweepTime ? `${lastSweepTime}` : ''}
                    </span>
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                      nasaFirmsKey
                        ? 'border-emerald-500/50 bg-emerald-950/60 text-emerald-300'
                        : 'border-cyan-500/50 bg-cyan-950/60 text-cyan-300'
                    }`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${nasaFirmsKey ? 'bg-emerald-400 animate-pulse' : 'bg-cyan-400'}`} />
                      {nasaFirmsKey ? 'NASA En Vivo' : 'Dinámico Hoy'}
                    </span>
                  </div>
                </div>

                {/* Selector rápido de Ventana Temporal (12 / 24 / 36 / 72 horas) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-cyan-400" />
                      Ventana de Registro
                    </span>
                    <span className="font-mono text-cyan-300">Últimas {hours}h</span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {TIME_WINDOWS.map(opt => (
                      <button
                        key={opt}
                        onClick={() => handleChangeTimeWindow(opt)}
                        className={`py-1 px-1.5 rounded text-[11px] font-bold border transition-all ${
                          hours === opt
                            ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                            : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {opt}h
                      </button>
                    ))}
                  </div>
                </div>

                {/* Filtro rápido de Principales Anomalías Térmicas (FRP) */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                    <span className="flex items-center gap-1">
                      <Filter className="w-3 h-3 text-amber-400" />
                      Principales Anomalías (FRP)
                    </span>
                    <span className="font-mono text-slate-500">
                      {filteredAnomalies.length}/{anomalies.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      onClick={() => handleChangeMinFrp(0, 'Todas las anomalías')}
                      className={`py-1 px-1.5 rounded text-[11px] font-semibold border transition-all ${
                        minFrp === 0
                          ? 'bg-cyan-600 text-white border-cyan-500 shadow-sm'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      Todas
                    </button>
                    <button
                      onClick={() => handleChangeMinFrp(10, 'Principales (≥10 MW)')}
                      className={`py-1 px-1.5 rounded text-[11px] font-semibold border transition-all ${
                        minFrp === 10
                          ? 'bg-amber-600 text-white border-amber-500 shadow-sm'
                          : 'bg-slate-950 text-amber-300/80 border-slate-800 hover:text-amber-300'
                      }`}
                    >
                      Princip. ≥10MW
                    </button>
                    <button
                      onClick={() => handleChangeMinFrp(50, 'Críticas (≥50 MW)')}
                      className={`py-1 px-1.5 rounded text-[11px] font-semibold border transition-all ${
                        minFrp === 50
                          ? 'bg-rose-600 text-white border-rose-500 shadow-sm'
                          : 'bg-slate-950 text-rose-300/80 border-slate-800 hover:text-rose-300'
                      }`}
                    >
                      Críticas ≥50MW
                    </button>
                  </div>
                </div>

                {/* Filtros de Sensor y Sector */}
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    value={filterSatellite}
                    onChange={e => setFilterSatellite(e.target.value)}
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-300 focus:outline-none focus:border-cyan-500"
                  >
                    <option value="ALL">Todos los Sensores</option>
                    <option value="VIIRS">Solo VIIRS (375m)</option>
                    <option value="MODIS">Solo MODIS (1km)</option>
                  </select>

                  <input
                    type="text"
                    placeholder="Filtrar por sector..."
                    value={searchSector}
                    onChange={e => setSearchSector(e.target.value)}
                    className="bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-300 placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>

              {/* Listado scrolleable de focos */}
              <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60 p-2 space-y-1">
                {loading ? (
                  <div className="p-8 text-center text-xs text-slate-400 flex flex-col items-center justify-center gap-2">
                    <RefreshCw className="w-5 h-5 text-cyan-400 animate-spin" />
                    <span>Sincronizando telemetría satelital...</span>
                  </div>
                ) : filteredAnomalies.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                    <div className="w-8 h-8 rounded-full bg-slate-800 flex items-center justify-center mx-auto text-emerald-400">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <p className="font-semibold text-slate-300">
                      {nasaFirmsKey && anomalies.length === 0
                        ? `0 anomalías térmicas en Sumapaz (${hours}h)`
                        : 'Sin focos bajo los criterios seleccionados'}
                    </p>
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      {nasaFirmsKey && anomalies.length === 0
                        ? `Los satélites VIIRS/MODIS no reportan incendios activos en el Páramo de Sumapaz durante las últimas ${hours} horas.`
                        : 'Prueba cambiando el filtro de FRP, ampliando la ventana (12h/24h/36h/72h) o haciendo un nuevo barrido.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      {minFrp > 0 && (
                        <button
                          onClick={() => handleChangeMinFrp(0, 'Todas las anomalías')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border border-amber-700/50 transition-colors"
                        >
                          <span>Ver todas</span>
                        </button>
                      )}
                      <button
                        onClick={handleRefreshSweep}
                        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors"
                      >
                        <RefreshCw className="w-3 h-3 text-cyan-400" />
                        <span>Nuevo Barrido</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  filteredAnomalies.map(item => {
                    const isSelected = selectedAnomaly?.id === item.id;
                    const tempC = (item.bright_ti4 - 273.15).toFixed(1);
                    const frpColor =
                      item.risk_level === 'ALTO'
                        ? 'text-rose-400'
                        : item.risk_level === 'MEDIO'
                        ? 'text-amber-400'
                        : 'text-emerald-400';
                    const ageLabel =
                      item.hours_ago !== undefined
                        ? item.hours_ago < 1
                          ? `hace ${Math.max(1, Math.round(item.hours_ago * 60))}m`
                          : `hace ${item.hours_ago.toFixed(1)}h`
                        : `${item.acq_time}Z`;

                    return (
                      <div
                        key={item.id}
                        onClick={() => handleFocusAnomaly(item)}
                        className={`p-2.5 rounded-lg border transition-all cursor-pointer ${
                          isSelected
                            ? 'border-cyan-500 bg-slate-800/90 shadow-md'
                            : 'border-slate-800/80 bg-slate-950/50 hover:bg-slate-800/50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-200 truncate pr-2">
                            {item.sector}
                          </span>
                          <span className={`font-mono font-bold text-xs ${frpColor} tabular-nums shrink-0`}>
                            {item.frp} MW
                          </span>
                        </div>

                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400 font-mono">
                          <span className="truncate">{item.satellite}</span>
                          <span>{tempC}°C</span>
                          <span className="text-cyan-300/90">{ageLabel}</span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Footer del inspector con coordenadas de selección activa */}
              {selectedAnomaly && (
                <div className="p-3 border-t border-slate-800 bg-slate-950/90 text-xs font-mono space-y-1">
                  <div className="flex items-center justify-between text-slate-400">
                    <span>Foco Seleccionado:</span>
                    <span className="text-cyan-400 font-bold">{selectedAnomaly.id}</span>
                  </div>
                  <div className="text-slate-300">
                    Lat: {selectedAnomaly.latitude.toFixed(4)}°, Lon: {selectedAnomaly.longitude.toFixed(4)}°
                  </div>
                  <div className="text-[10px] text-slate-500">
                    DMS: {decimalToDMS(selectedAnomaly.latitude, true)} {decimalToDMS(selectedAnomaly.longitude, false)}
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Panel Inline de Logs (Móvil & Desktop) */}
              <div className="p-3 border-b border-slate-800 space-y-2 bg-slate-900">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Registro de Logs ({filteredLogs.length})
                    </h2>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={handleCopyLogs}
                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                      title="Copiar logs filtrados"
                    >
                      {logsCopied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    </button>
                    <button
                      onClick={() => setShowLogsModal(true)}
                      className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700"
                      title="Abrir visor completo de logs"
                    >
                      <Maximize2 className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => setLogs([])}
                      className="p-1 rounded bg-slate-800 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700"
                      title="Limpiar logs"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {([
                    { id: 'ALL', label: 'Todos' },
                    { id: 'DETECTION', label: 'Focos' },
                    { id: 'SYSTEM', label: 'Sistema' },
                    { id: 'WARN', label: 'Alertas' }
                  ] as const).map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setLogFilter(tab.id)}
                      className={`py-1 rounded text-[10px] font-bold border transition-all ${
                        logFilter === tab.id
                          ? 'bg-emerald-600 text-white border-emerald-500'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  placeholder="Buscar en logs (sector, NASA, error)..."
                  value={logSearch}
                  onChange={e => setLogSearch(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded px-2 py-1 text-xs text-slate-300 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex-1 min-h-[240px] overflow-y-auto p-2 space-y-1.5 bg-slate-950/70 font-mono text-[11px]">
                {filteredLogs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Sin registros para el filtro actual.
                  </div>
                ) : (
                  filteredLogs.map(log => {
                    const badgeStyle =
                      log.level === 'DETECTION'
                        ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                        : log.level === 'TELEMETRY'
                        ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
                        : log.level === 'WARN'
                        ? 'bg-orange-950/70 text-orange-300 border-orange-500/40'
                        : log.level === 'ERROR'
                        ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                        : 'bg-slate-800 text-slate-300 border-slate-700';

                    return (
                      <div
                        key={log.id}
                        className="p-2 rounded-lg bg-slate-900/90 border border-slate-800/90 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${badgeStyle}`}>
                            {log.level} · {log.source}
                          </span>
                          <span className="text-[10px] text-slate-500 shrink-0">{log.timestamp}</span>
                        </div>
                        <p className="text-slate-200 leading-snug font-sans text-[11px]">{log.message}</p>
                        {log.details && (
                          <p className="text-[10px] text-slate-400 break-words">{log.details}</p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </aside>

      </main>

      {/* ===================================================================== */}
      {/* FOOTER BAR: Botones de Acción y Herramientas del Pie de Página        */}
      {/* ===================================================================== */}
      <footer className="border-t border-slate-800 bg-slate-950/95 backdrop-blur-md px-3 sm:px-5 py-2.5 z-30 shrink-0 pb-[max(0.6rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          
          {/* Grupo de Botones de Acción del Pie de Página */}
          <div className="flex flex-wrap items-center gap-2">

            <button
              onClick={() => setShowReportModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm transition-all active:scale-95"
              title="Generar e imprimir reporte táctico para brigadistas y guardaparques"
            >
              <FileText className="w-3.5 h-3.5 text-slate-950" />
              <span>Reporte Brigadas</span>
            </button>

            <button
              onClick={() => setShowLogsModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition-all active:scale-95"
              title="Ver logs del sistema, telemetría NASA y anomalías detectadas"
            >
              <Terminal className="w-3.5 h-3.5 text-emerald-400" />
              <span>Logs ({logs.length})</span>
            </button>

            <button
              onClick={() => setShowScienceModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-all active:scale-95"
              title="Ver fundamentos científicos de la teledetección infrarroja"
            >
              <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
              <span>Divulgación Científica</span>
            </button>

            <button
              onClick={handleExportCSV}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all active:scale-95"
              title="Exportar archivo CSV con coordenadas y datos de focos"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>Exportar CSV</span>
            </button>

            {!isInstalled && (
              <button
                onClick={handleInstallClick}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-cyan-950/80 hover:bg-cyan-900 text-cyan-300 border border-cyan-700/60 transition-all active:scale-95"
                title="Instalar como app móvil nativa en Android o iPhone"
              >
                <Smartphone className="w-3.5 h-3.5 text-cyan-400" />
                <span className="hidden sm:inline">Instalar App Móvil</span>
                <span className="sm:hidden">Instalar</span>
              </button>
            )}
          </div>

          {/* Resumen de Telemetría y Coordenadas */}
          <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono">
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-slate-300">Sumapaz</span>
              <span className="text-slate-500 hidden md:inline">· 3.7°N a 4.4°N / -74.5°W a -73.9°W</span>
            </div>
            <span className="text-slate-700 hidden md:inline">|</span>
            <span className="text-slate-400 hidden lg:inline">VIIRS NOAA-20/21 · MODIS Terra/Aqua</span>
          </div>

        </div>
      </footer>

      {/* Indicador de conexión offline para trabajo de campo en el páramo */}
      {!isOnline && (
        <div className="fixed bottom-14 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600/95 backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-white shadow-2xl border border-amber-400/30">
          <WifiOff className="w-4 h-4 text-white animate-pulse" />
          <span>Modo de campo sin conexión · Datos en caché</span>
        </div>
      )}


      {/* ===================================================================== */}
      {/* MODAL 1: DIVULGACIÓN CIENTÍFICA (Física de Teledetección y Fuego)     */}
      {/* ===================================================================== */}
      {showScienceModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto">
          <div className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            
            {/* Modal Header */}
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-cyan-950 border border-cyan-700/60 flex items-center justify-center text-cyan-400">
                  <BookOpen className="w-5 h-5 text-cyan-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Divulgación Científica: Teledetección Térmica Satelital
                  </h3>
                  <p className="text-xs text-slate-400">
                    Física de la radiación electromagnética aplicada a la protección del Páramo de Sumapaz
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowScienceModal(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-6 text-sm text-slate-300">
              
              {/* Sección 1: Ley de Stefan-Boltzmann */}
              <article className="bg-slate-950/60 p-4 rounded-xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-cyan-400 text-sm">
                    1. Ley de Stefan-Boltzmann: Emitancia Radiativa Total
                  </h4>
                  <span className="text-xs font-mono text-slate-400 font-bold">
                    E = &epsilon; &middot; &sigma; &middot; T<sup>4</sup>
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  Todo cuerpo con temperatura absoluta <span className="font-mono text-cyan-300">T</span> (Kelvin) irradia energía electromagnética. La potencia radiada total por metro cuadrado aumenta con la <strong>cuarta potencia</strong> de la temperatura absoluta.
                </p>
                <div className="bg-slate-900/90 p-3 rounded-lg border border-slate-800 text-xs font-mono space-y-1">
                  <div className="text-slate-400">&sigma; = 5.670374 &times; 10<sup>-8</sup> W/(m&sup2;&middot;K<sup>4</sup>) (Constante de Stefan-Boltzmann)</div>
                  <div className="text-slate-400">&epsilon; = Emisividad de biomasa de alta montaña (&asymp; 0.95 en frailejonal y turbera)</div>
                  <div className="text-amber-400 font-semibold pt-1">
                    &rarr; Efecto Exponencial: Si la temperatura sube de 300 K (27&deg;C ambiente) a 600 K (327&deg;C combustión), la energía radiada se multiplica por 16 (2<sup>4</sup>).
                  </div>
                </div>
              </article>

              {/* Sección 2: Ley de Desplazamiento de Wien */}
              <article className="bg-slate-950/60 p-4 rounded-xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-amber-400 text-sm">
                    2. Ley de Wien: Por qué se vigila el Infrarrojo Medio (3.9 &mu;m)
                  </h4>
                  <span className="text-xs font-mono text-slate-400 font-bold">
                    &lambda;<sub>m&aacute;x</sub> &middot; T = b &asymp; 2897.77 &mu;m&middot;K
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  La longitud de onda con máxima potencia emitida se desplaza hacia longitudes de onda más cortas a medida que aumenta la temperatura.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-900/90 p-3 rounded-lg border border-slate-800 space-y-1">
                    <span className="font-bold text-slate-200">Suelo y Vegetación Fría (300 K):</span>
                    <p className="font-mono text-slate-400">&lambda;<sub>m&aacute;x</sub> = 2898 / 300 &asymp; 9.66 &mu;m</p>
                    <p className="text-[11px] text-slate-400">
                      Su pico está en el Infrarrojo Térmico Lejano (Canal TIR &sim;11 &mu;m).
                    </p>
                  </div>
                  <div className="bg-slate-900/90 p-3 rounded-lg border border-slate-800 space-y-1">
                    <span className="font-bold text-amber-400">Frente de Fuego Activo (800 &ndash; 1200 K):</span>
                    <p className="font-mono text-amber-400">&lambda;<sub>m&aacute;x</sub> = 2898 / 800 &asymp; 3.62 &mu;m</p>
                    <p className="text-[11px] text-slate-400">
                      Su pico cae exactamente en el Infrarrojo Medio (Canal MIR 3.7 &ndash; 3.9 &mu;m: Banda I-4 de VIIRS y Banda 21/22 de MODIS).
                    </p>
                  </div>
                </div>

                <div className="bg-emerald-950/40 border border-emerald-500/30 p-2.5 rounded-lg text-xs text-emerald-300">
                  <strong>Principio Sub-Píxel:</strong> Aunque una quema ocupe solo el 0.05% de un píxel de 375 m, la emisión a 3.9 &mu;m satura el sensor óptico, permitiendo a los satélites alertar al Parque Nacional antes de que el fuego se propague.
                </div>
              </article>

              {/* Sección 3: Potencia Radiativa de Fuego (FRP) */}
              <article className="bg-slate-950/60 p-4 rounded-xl border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-rose-400 text-sm">
                    3. Potencia Radiativa de Fuego (FRP en Megavatios)
                  </h4>
                  <span className="text-xs font-mono text-slate-400 font-bold">
                    Tasa Biomasa (kg/s) &asymp; 0.368 &times; FRP
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-300">
                  Desarrollado por Wooster et al. (2005), el FRP cuantifica la energía radiada instantánea generada por la combustión de biomasa, directamente proporcional a la tasa de pérdida de vegetación.
                </p>
                <div className="bg-slate-900/90 p-3 rounded-lg border border-slate-800 text-xs font-mono space-y-1">
                  <div>Un incendio de <strong>50 MW</strong> en Sumapaz consume aprox. <strong>18.4 kg de vegetación de páramo por segundo</strong> (frailejones, chusque y turba).</div>
                </div>
              </article>

              {/* SIMULADOR DIDÁCTICO INTERACTIVO */}
              <div className="p-4 rounded-xl bg-slate-950 border border-cyan-800/60 space-y-3">
                <div className="flex items-center justify-between">
                  <h5 className="font-bold text-xs uppercase tracking-wider text-cyan-300">
                    Laboratorio Didáctico: Variar Temperatura del Emisor
                  </h5>
                  <span className="font-mono text-xs font-bold text-white bg-slate-900 px-2 py-0.5 rounded border border-slate-700">
                    {simTempK} K ({(simTempK - 273.15).toFixed(0)}°C)
                  </span>
                </div>

                <input
                  type="range"
                  min="300"
                  max="1400"
                  step="25"
                  value={simTempK}
                  onChange={e => setSimTempK(parseInt(e.target.value, 10))}
                  className="w-full accent-cyan-400 cursor-pointer"
                />

                <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                  <div className="bg-slate-900/90 p-2 rounded border border-slate-800">
                    <div className="text-[10px] text-slate-400">Pico de Wien (&lambda;<sub>m&aacute;x</sub>)</div>
                    <div className="text-amber-400 font-bold text-sm mt-0.5">{simWienPeakMicrons} &mu;m</div>
                    <div className="text-[9px] text-slate-500">
                      {simWienPeakMicrons < 4.5 ? 'Sensible a Canal MIR 3.9µm' : 'Infrarrojo Térmico'}
                    </div>
                  </div>
                  <div className="bg-slate-900/90 p-2 rounded border border-slate-800">
                    <div className="text-[10px] text-slate-400">Flujo Stefan-B.</div>
                    <div className="text-cyan-400 font-bold text-sm mt-0.5">{simStefanFluxKW} kW/m²</div>
                    <div className="text-[9px] text-slate-500">Emitancia total</div>
                  </div>
                  <div className="bg-slate-900/90 p-2 rounded border border-slate-800">
                    <div className="text-[10px] text-slate-400">Pérdida Biomasa</div>
                    <div className="text-rose-400 font-bold text-sm mt-0.5">~{simBiomassRate} kg/s</div>
                    <div className="text-[9px] text-slate-500">Tasa de combustión</div>
                  </div>
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-900/90 flex justify-end">
              <button
                onClick={() => setShowScienceModal(false)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              >
                Cerrar Fundamentos
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: REPORTE DE RIESGO PARA BRIGADAS (Imprimible y Descargable)   */}
      {/* ===================================================================== */}
      {showReportModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm overflow-y-auto">
          <div
            id="printable-report-area"
            className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-slate-100"
          >
            {/* Header (No imprimible) */}
            <div className="p-4 border-b border-slate-800 flex items-center justify-between bg-slate-900 print:hidden">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-950/90 border border-amber-600/70 flex items-center justify-center text-amber-400 font-bold">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">
                    Reporte Táctico de Riesgo para Brigadas de Terreno
                  </h3>
                  <p className="text-xs text-slate-400">
                    Parque Nacional Natural Sumapaz · Cruz Roja · Defensa Civil · Bomberos
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowReportModal(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Cuerpo del Reporte Táctico */}
            <div className="p-6 overflow-y-auto space-y-5 text-xs text-slate-300 print:text-black">
              
              {/* Encabezado Institucional */}
              <div className="border-b border-slate-800 print:border-black pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-white print:text-black uppercase tracking-wider">
                    Dossier Operativo de Anomalías Térmicas Satelitales
                  </h4>
                  <p className="text-slate-400 print:text-gray-700 text-xs">
                    Bounding Box: 3.70°N a 4.40°N | -74.50°W a -73.90°W
                  </p>
                </div>
                <div className="text-right text-xs font-mono">
                  <div>Fecha de Emisión: {new Date().toISOString().substring(0, 19).replace('T', ' ')} UTC</div>
                  <div className="text-amber-400 print:text-black font-bold">Ventana Analizada: {hours} Horas</div>
                </div>
              </div>

              {/* Indicadores de Mando y Control */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-slate-950 print:bg-gray-100 border border-slate-800 print:border-gray-300">
                  <div className="text-slate-400 print:text-gray-600 text-[11px]">Nivel de Alerta</div>
                  <div className={`text-base font-bold mt-1 uppercase ${metrics.alertStatus.color} print:text-black`}>
                    {metrics.alertStatus.text}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-950 print:bg-gray-100 border border-slate-800 print:border-gray-300">
                  <div className="text-slate-400 print:text-gray-600 text-[11px]">Total Focos Activos</div>
                  <div className="text-base font-mono font-bold text-white print:text-black mt-1">
                    {metrics.total}
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-950 print:bg-gray-100 border border-slate-800 print:border-gray-300">
                  <div className="text-slate-400 print:text-gray-600 text-[11px]">Pico Máximo FRP</div>
                  <div className="text-base font-mono font-bold text-amber-400 print:text-black mt-1">
                    {metrics.maxFrp.toFixed(1)} MW
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-slate-950 print:bg-gray-100 border border-slate-800 print:border-gray-300">
                  <div className="text-slate-400 print:text-gray-600 text-[11px]">Focos Críticos (&ge;50 MW)</div>
                  <div className="text-base font-mono font-bold text-rose-400 print:text-black mt-1">
                    {metrics.highRisk}
                  </div>
                </div>
              </div>

              {/* Recomendaciones Tácticas para Guardaparques y Brigadistas */}
              <div className="p-3.5 rounded-lg bg-slate-950 print:bg-gray-50 border border-slate-800 print:border-gray-300 space-y-2">
                <h5 className="font-bold text-amber-400 print:text-black text-xs uppercase tracking-wider">
                  Recomendaciones Operativas para Ecosistema de Alta Montaña:
                </h5>
                <ul className="list-disc list-inside space-y-1 text-slate-300 print:text-gray-800 text-xs leading-relaxed">
                  <li>
                    <strong>Quema en Turberas y Fuego Subterráneo:</strong> Los colchones de turba y musgo en Sumapaz pueden mantener brasas subterráneas activas sin llama visible durante 48 a 72 horas.
                  </li>
                  <li>
                    <strong>Vientos de Ladera:</strong> Durante la mañana y mediodía, las corrientes anabáticas ascienden rápidamente por los cañones del Río Blanco y Cabrera, avivando frentes de fuego hacia los frailejonales.
                  </li>
                  <li>
                    <strong>Protocolo GPS:</strong> Cargar las siguientes coordenadas en navegadores Garmin / GPS móvil (Datum WGS84) para verificación de terreno y trazado de líneas de defensa.
                  </li>
                </ul>
              </div>

              {/* Tabla de Geolocalización para GPS Garmin/Móvil */}
              <div className="space-y-2">
                <h5 className="font-bold text-white print:text-black text-xs uppercase tracking-wider">
                  Listado de Coordenadas de Intervención (WGS84):
                </h5>
                <div className="overflow-x-auto border border-slate-800 print:border-gray-300 rounded-lg max-h-64">
                  <table className="w-full text-left text-xs divide-y divide-slate-800 print:divide-gray-300">
                    <thead className="bg-slate-950 print:bg-gray-100 text-slate-400 print:text-gray-700 font-mono text-[11px]">
                      <tr>
                        <th className="p-2">ID</th>
                        <th className="p-2">Sector</th>
                        <th className="p-2">Lat / Lon (Dec)</th>
                        <th className="p-2">Coordenadas DMS</th>
                        <th className="p-2">FRP (MW)</th>
                        <th className="p-2">Temp (K)</th>
                        <th className="p-2">Sensor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 print:divide-gray-200 font-mono text-[11px]">
                      {filteredAnomalies.map(a => (
                        <tr key={a.id} className="hover:bg-slate-800/40 print:hover:bg-transparent">
                          <td className="p-2 text-cyan-300 print:text-black font-bold">{a.id}</td>
                          <td className="p-2 text-slate-200 print:text-black font-sans">{a.sector}</td>
                          <td className="p-2">{a.latitude.toFixed(4)}, {a.longitude.toFixed(4)}</td>
                          <td className="p-2 text-slate-400 print:text-gray-700">
                            {decimalToDMS(a.latitude, true)} {decimalToDMS(a.longitude, false)}
                          </td>
                          <td className={`p-2 font-bold ${
                            a.risk_level === 'ALTO'
                              ? 'text-rose-400 print:text-red-700'
                              : a.risk_level === 'MEDIO'
                              ? 'text-amber-400 print:text-amber-700'
                              : 'text-emerald-400 print:text-green-700'
                          }`}>
                            {a.frp} MW
                          </td>
                          <td className="p-2">{a.bright_ti4} K</td>
                          <td className="p-2 font-sans">{a.satellite}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </div>

            {/* Footer con Acciones de Descarga e Impresión */}
            <div className="p-4 border-t border-slate-800 bg-slate-900 flex items-center justify-between print:hidden">
              <span className="text-[11px] text-slate-400">
                Formato estándar para Puesto de Mando Unificado (PMU)
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportCSV}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar CSV</span>
                </button>
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir Dossier</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}



      {/* ===================================================================== */}
      {/* MODAL: Configuración de Clave NASA FIRMS API (Datos en Tiempo Real)   */}
      {/* ===================================================================== */}
      {showNasaKeyModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col">
            
            {/* Header */}
            <div className="p-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-950/80 border border-emerald-500/50 text-emerald-400">
                  <Satellite className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Conexión NASA FIRMS en Vivo</h3>
                  <p className="text-xs text-slate-400">Teledetección satelital VIIRS & MODIS en tiempo real</p>
                </div>
              </div>
              <button
                onClick={() => setShowNasaKeyModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Contenido */}
            <div className="p-5 space-y-4 text-xs text-slate-300">
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-cyan-400 shrink-0" />
                  ¿Cómo funciona la telemetría en tiempo real?
                </span>
                <p className="text-slate-400 leading-relaxed text-[11px]">
                  Por defecto, la aplicación opera en <strong>Modo Simulación Dinámica</strong> con fecha y hora actualizadas automáticamente para el Páramo de Sumapaz. Si deseas consultar satélites reales de la NASA cada vez que abras la página, necesitas una clave gratuita <strong>MAP_KEY</strong> emitida por la NASA.
                </p>
              </div>

              <div className="space-y-2">
                <span className="font-semibold text-slate-200">Pasos para obtener tu clave gratuita (30 segundos):</span>
                <ol className="list-decimal list-inside space-y-1 text-slate-400 text-[11px] pl-1">
                  <li>
                    Abre el enlace oficial de la NASA:{' '}
                    <a
                      href="https://firms.modaps.eosdis.nasa.gov/api/map_key/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-cyan-400 underline inline-flex items-center gap-0.5 hover:text-cyan-300 font-mono"
                    >
                      firms.modaps.eosdis.nasa.gov/api/map_key/
                      <ExternalLink className="w-3 h-3 inline ml-0.5" />
                    </a>
                  </li>
                  <li>Escribe tu correo electrónico y haz clic en <em>"Submit"</em>.</li>
                  <li>La NASA te enviará un correo de inmediato con tu <strong>MAP_KEY</strong>.</li>
                  <li>Pega ese código aquí abajo y haz clic en Guardar.</li>
                </ol>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="text-[11px] font-mono font-semibold text-slate-300 flex items-center justify-between">
                  <span>Tu NASA FIRMS MAP_KEY:</span>
                  {nasaFirmsKey && (
                    <span className="text-emerald-400 text-[10px] flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Clave Activa
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  value={keyInput}
                  onChange={e => setKeyInput(e.target.value)}
                  placeholder="Ej: a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>

              {keyFeedback && (
                <div className="p-2.5 rounded-lg bg-slate-800/80 border border-slate-700 text-xs text-cyan-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{keyFeedback}</span>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-slate-800 bg-slate-950/80 flex items-center justify-between gap-3">
              <button
                onClick={() => handleSaveNasaKey('')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 transition-colors"
              >
                Limpiar Clave (Modo Dinámico)
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowNasaKeyModal(false)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => handleSaveNasaKey(keyInput)}
                  className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors"
                >
                  Guardar y Sincronizar
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Guía de Instalación para iPhone (iOS) y Android                */}
      {/* ===================================================================== */}
      {showIOSInstallModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col">
            
            {/* Header */}
            <div className="p-4 border-b border-slate-800 bg-slate-950/80 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-cyan-950/80 border border-cyan-500/50 text-cyan-400">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Instalar en tu Móvil</h3>
                  <p className="text-[11px] text-slate-400">Acceso como App nativa en Android o iPhone</p>
                </div>
              </div>
              <button
                onClick={() => setShowIOSInstallModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Contenido guiado */}
            <div className="p-5 space-y-4 text-xs text-slate-300">
              {isIOS ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                    <span className="font-bold text-slate-100 flex items-center gap-1.5">
                      <Share2 className="w-4 h-4 text-cyan-400" />
                      Instalación en iPhone / iPad (Safari):
                    </span>
                    <ol className="list-decimal list-inside space-y-2 text-slate-300 text-[11px] pt-1">
                      <li className="leading-relaxed">
                        En la barra inferior de Safari, pulsa el botón <strong>Compartir</strong> (ícono de cuadro con flecha hacia arriba <Share2 className="w-3.5 h-3.5 inline text-cyan-400 mx-0.5" />).
                      </li>
                      <li className="leading-relaxed">
                        Desplázate hacia abajo en la lista y selecciona <strong>"Añadir a la pantalla de inicio"</strong> (+).
                      </li>
                      <li className="leading-relaxed">
                        Pulsa <strong>"Añadir"</strong> arriba a la derecha.
                      </li>
                    </ol>
                  </div>
                  <p className="text-[11px] text-emerald-400 text-center font-medium bg-emerald-950/40 border border-emerald-800/40 rounded-lg p-2">
                    ✓ Se abrirá a pantalla completa sin barras del navegador como una app nativa.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 space-y-2">
                    <span className="font-bold text-slate-100 flex items-center gap-1.5">
                      <Smartphone className="w-4 h-4 text-emerald-400" />
                      Instalación en Android (Chrome):
                    </span>
                    <ol className="list-decimal list-inside space-y-2 text-slate-300 text-[11px] pt-1">
                      <li className="leading-relaxed">Pulsa el menú de <strong>tres puntos (⋮)</strong> arriba a la derecha en Chrome.</li>
                      <li className="leading-relaxed">Selecciona <strong>"Instalar aplicación"</strong> o <strong>"Añadir a la pantalla de inicio"</strong>.</li>
                      <li className="leading-relaxed">Confirma y el icono de Guardabosques Sumapaz aparecerá en tu teléfono.</li>
                    </ol>
                  </div>
                  {deferredPrompt && (
                    <button
                      onClick={() => {
                        setShowIOSInstallModal(false);
                        handleInstallClick();
                      }}
                      className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow-lg transition-all"
                    >
                      Instalar Automáticamente
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-3 border-t border-slate-800 bg-slate-950/80 flex justify-end">
              <button
                onClick={() => setShowIOSInstallModal(false)}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              >
                Cerrar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: Menú Completo de Herramientas y Acciones para Móviles          */}
      {/* ===================================================================== */}
      {showMobileToolsModal && (
        <div className="fixed inset-0 z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/85 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            
            {/* Header del menú móvil */}
            <div className="p-4 border-b border-slate-800 bg-slate-950/90 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-950/80 border border-emerald-500/50 text-emerald-400">
                  <Compass className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">Herramientas y Acciones</h3>
                  <p className="text-[11px] text-slate-400">Acceso completo a todas las funciones en tu móvil</p>
                </div>
              </div>
              <button
                onClick={() => setShowMobileToolsModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Lista scrolleable de todas las herramientas */}
            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              
              {/* Sección 1: Reportes y Divulgación */}
              <div className="space-y-2">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Reportes & Operación
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setShowMobileToolsModal(false);
                      setShowReportModal(true);
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition-all text-left shadow-sm active:scale-98"
                  >
                    <FileText className="w-5 h-5 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Reporte Brigadas</div>
                      <div className="text-[10px] text-slate-900/80 font-normal">Táctico para guardaparques y bomberos</div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      setShowMobileToolsModal(false);
                      setShowScienceModal(true);
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-all text-left active:scale-98"
                  >
                    <BookOpen className="w-5 h-5 text-cyan-400 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Divulgación Científica</div>
                      <div className="text-[10px] text-slate-400 font-normal">Stefan-Boltzmann, Wien y física térmica</div>
                    </div>
                  </button>



                  <button
                    onClick={() => {
                      setShowMobileToolsModal(false);
                      handleExportCSV();
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all text-left active:scale-98"
                  >
                    <Download className="w-5 h-5 text-sky-400 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Exportar CSV de Focos</div>
                      <div className="text-[10px] text-slate-400 font-normal">Descargar planilla con los {filteredAnomalies.length} focos</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Sección 2: Telemetría y Configuración Satelital */}
              <div className="space-y-2 pt-1 border-t border-slate-800">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Telemetría & Satélites
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      setKeyInput(nasaFirmsKey);
                      setShowMobileToolsModal(false);
                      setShowNasaKeyModal(true);
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-600/60 text-slate-200 transition-all text-left active:scale-98"
                  >
                    <Satellite className={`w-5 h-5 shrink-0 ${nasaFirmsKey ? 'text-emerald-400' : 'text-slate-400'}`} />
                    <div>
                      <div className="text-xs font-bold">
                        {nasaFirmsKey ? 'Clave NASA: Activa' : 'Conectar Clave NASA FIRMS'}
                      </div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        {nasaFirmsKey ? 'Datos en vivo de satélites VIIRS/MODIS' : 'Configurar acceso satelital gratuito'}
                      </div>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      setShowMobileToolsModal(false);
                      handleRefreshSweep();
                    }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-cyan-500/60 text-slate-200 transition-all text-left active:scale-98"
                  >
                    <RefreshCw className={`w-5 h-5 text-cyan-400 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                    <div>
                      <div className="text-xs font-bold">Nuevo Barrido Satelital</div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        {lastSweepTime ? `Último paso: ${lastSweepTime}` : 'Refrescar mediciones térmicas'}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Selector de Horas en Móvil */}
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                  <span className="text-[11px] text-slate-400 font-semibold block">Ventana Temporal de Análisis:</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TIME_WINDOWS.map(opt => (
                      <button
                        key={opt}
                        onClick={() => {
                          handleChangeTimeWindow(opt);
                          setShowMobileToolsModal(false);
                        }}
                        className={`py-2 text-xs font-bold rounded-lg transition-all ${
                          hours === opt
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-slate-900 text-slate-400 border border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {opt}h
                      </button>
                    ))}
                  </div>
                </div>

                {/* Botón de Logs en Menú Móvil */}
                <button
                  onClick={() => {
                    setShowMobileToolsModal(false);
                    setShowLogsModal(true);
                  }}
                  className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/60 text-emerald-300 font-bold text-xs"
                >
                  <span className="flex items-center gap-2">
                    <Terminal className="w-4 h-4 text-emerald-400" />
                    Ver Logs de Telemetría y Detecciones
                  </span>
                  <span className="font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-700">
                    {logs.length}
                  </span>
                </button>
              </div>

              {/* Sección 3: Controles del Mapa */}
              <div className="space-y-2 pt-1 border-t border-slate-800">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  Controles de Cartografía
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => {
                      handleRecenter();
                      setShowMobileToolsModal(false);
                      if (window.innerWidth < 768) {
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    }}
                    className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-cyan-300 font-semibold text-xs active:scale-98"
                  >
                    <Compass className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>Centrar Sumapaz</span>
                  </button>

                  <button
                    onClick={() => {
                      setShowLandmarks(!showLandmarks);
                    }}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold active:scale-98 ${
                      showLandmarks
                        ? 'bg-purple-950/80 text-purple-300 border-purple-600/70'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    <MapPin className="w-4 h-4 text-purple-400 shrink-0" />
                    <span>{showLandmarks ? 'Hitos: Activos' : 'Hitos: Ocultos'}</span>
                  </button>
                </div>

                {/* Selector de Capa en Móvil */}
                <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-1.5">
                  <span className="text-[11px] text-slate-400 font-semibold block">Capa Cartográfica Base:</span>
                  <div className="grid grid-cols-4 gap-1">
                    {(['topo', 'sat', 'dark', 'osm'] as const).map(type => (
                      <button
                        key={type}
                        onClick={() => {
                          setMapLayerType(type);
                          setShowMobileToolsModal(false);
                        }}
                        className={`py-1.5 text-[11px] font-semibold rounded-lg transition-all capitalize ${
                          mapLayerType === type
                            ? 'bg-cyan-600 text-white font-bold'
                            : 'bg-slate-900 text-slate-400 border border-slate-800'
                        }`}
                      >
                        {type === 'topo' ? 'Relieve' : type === 'sat' ? 'Satélite' : type === 'dark' ? 'Oscuro' : 'Vías'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Sección 4: Instalación Móvil PWA */}
              {!isInstalled && (
                <div className="pt-1 border-t border-slate-800">
                  <button
                    onClick={() => {
                      setShowMobileToolsModal(false);
                      handleInstallClick();
                    }}
                    className="w-full flex items-center justify-center gap-2 p-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs shadow-lg transition-all active:scale-98"
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Instalar como App Nativa en Android / iPhone</span>
                  </button>
                </div>
              )}

            </div>

            {/* Footer */}
            <div className="p-3 border-t border-slate-800 bg-slate-950/90 flex justify-between items-center shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <span className="text-[10px] text-slate-400">Páramo de Sumapaz · Monitoreo Satelital</span>
              <button
                onClick={() => setShowMobileToolsModal(false)}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors"
              >
                Cerrar Menú
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL: VISOR DE LOGS DE TELEMETRÍA Y DETECCIONES (Móvil & Desktop)   */}
      {/* ===================================================================== */}
      {showLogsModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-2 sm:p-4 bg-slate-950/85 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-slate-100">
            
            {/* Modal Header */}
            <div className="p-3.5 sm:p-4 border-b border-slate-800 flex items-center justify-between bg-slate-950/90 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-950/80 border border-emerald-500/50 flex items-center justify-center text-emerald-400 shrink-0">
                  <Terminal className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-white truncate">
                    Visor de Logs del Sistema y Telemetría
                  </h3>
                  <p className="text-[11px] text-slate-400 font-mono truncate">
                    Ventana activa: {hours}h · {logs.length} registros · {dataSource}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowLogsModal(false)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-slate-800 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Controles de Filtrado de Logs */}
            <div className="p-3 border-b border-slate-800 bg-slate-900/95 flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
              <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center">
                {([
                  { id: 'ALL', label: `Todos (${logs.length})` },
                  { id: 'DETECTION', label: 'Detecciones' },
                  { id: 'SYSTEM', label: 'Sistema' },
                  { id: 'WARN', label: 'Alertas' }
                ] as const).map(tab => (
                  <button
                    key={tab.id}
                    onClick={() => setLogFilter(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all whitespace-nowrap ${
                      logFilter === tab.id
                        ? 'bg-emerald-600 text-white border-emerald-500 shadow-sm'
                        : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                placeholder="Filtrar por satélite, sector, mensaje o error..."
                value={logSearch}
                onChange={e => setLogSearch(e.target.value)}
                className="flex-1 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Cuerpo Scrolleable de Logs */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2 bg-slate-950/90 font-mono text-xs">
              {filteredLogs.length === 0 ? (
                <div className="py-12 text-center text-slate-500 space-y-2">
                  <Terminal className="w-8 h-8 mx-auto text-slate-600" />
                  <p className="font-sans text-xs">No hay registros de logs que coincidan con el filtro.</p>
                </div>
              ) : (
                filteredLogs.map(log => {
                  const badgeStyle =
                    log.level === 'DETECTION'
                      ? 'bg-amber-950/70 text-amber-300 border-amber-500/40'
                      : log.level === 'TELEMETRY'
                      ? 'bg-cyan-950/70 text-cyan-300 border-cyan-500/40'
                      : log.level === 'WARN'
                      ? 'bg-orange-950/70 text-orange-300 border-orange-500/40'
                      : log.level === 'ERROR'
                      ? 'bg-rose-950/70 text-rose-300 border-rose-500/40'
                      : 'bg-slate-800 text-slate-300 border-slate-700';

                  return (
                    <div
                      key={log.id}
                      className="p-2.5 sm:p-3 rounded-xl bg-slate-900/90 border border-slate-800/90 flex flex-col gap-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badgeStyle}`}>
                            {log.level}
                          </span>
                          <span className="text-[11px] font-bold text-cyan-300">
                            [{log.source}]
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500">{log.timestamp}</span>
                      </div>
                      <p className="text-slate-100 font-sans text-xs leading-relaxed">
                        {log.message}
                      </p>
                      {log.details && (
                        <p className="text-[11px] text-slate-400 break-words">
                          {log.details}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-3 sm:p-4 border-t border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyLogs}
                  disabled={filteredLogs.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors disabled:opacity-40"
                >
                  {logsCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-400" />}
                  <span>{logsCopied ? 'Copiado' : 'Copiar Logs'}</span>
                </button>
                <button
                  onClick={handleDownloadLogs}
                  disabled={logs.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 transition-colors disabled:opacity-40"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Descargar .log</span>
                </button>
                <button
                  onClick={() => setLogs([])}
                  disabled={logs.length === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-800 hover:bg-rose-950/60 text-rose-300 border border-slate-700 transition-colors disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpiar</span>
                </button>
              </div>
              <button
                onClick={() => setShowLogsModal(false)}
                className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                Cerrar Visor
              </button>
            </div>

          </div>
        </div>
      )}

    </div>
  );
}
