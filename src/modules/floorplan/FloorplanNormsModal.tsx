import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Cable, Ruler, ShieldCheck, X } from 'lucide-react';

interface FloorplanNormsModalProps {
  open: boolean;
  onClose: () => void;
}

export const FloorplanNormsModal: React.FC<FloorplanNormsModalProps> = ({ open, onClose }) => {
  const [tab, setTab] = useState<'routing' | 'heights' | 'cables'>('routing');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-card audit-modal-card"
        style={{ maxWidth: 820 }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title-row">
            <BookOpen size={18} style={{ color: '#3b82f6' }} />
            <h2>Справочник по прокладке кабелей (ПУЭ-7 · СП 256 · ГОСТ · TIA)</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: '10px 18px 0', display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`seg-btn ${tab === 'routing' ? 'active' : ''}`}
            style={{ border: '1px solid var(--border-subtle)' }}
            onClick={() => setTab('routing')}
          >
            <Cable size={13} />
            Правила трассировки и отступы
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'heights' ? 'active' : ''}`}
            style={{ border: '1px solid var(--border-subtle)' }}
            onClick={() => setTab('heights')}
          >
            <Ruler size={13} />
            Высоты установки (h)
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'cables' ? 'active' : ''}`}
            style={{ border: '1px solid var(--border-subtle)' }}
            onClick={() => setTab('cables')}
          >
            <ShieldCheck size={13} />
            Сечения, длины UTP и радиусы
          </button>
        </div>

        <div className="modal-body audit-body">
          {tab === 'routing' && (
            <table className="audit-table">
              <thead>
                <tr>
                  <th style={{ width: 210 }}>Требование</th>
                  <th style={{ width: 150 }}>Норма</th>
                  <th>Практическое правило прокладки</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Геометрия трасс (90°)</strong></td>
                  <td><span className="mono-badge">ПУЭ 2.1 / СП 256</span></td>
                  <td>Скрытая и открытая прокладка ведётся строго горизонтально и вертикально с поворотами под 90° параллельно стенам/перекрытиям (диагонали по стенам запрещены, исключение — пол в стяжке по согласованному проекту).</td>
                </tr>
                <tr>
                  <td><strong>Отступ от перекрытия / углов</strong></td>
                  <td><span className="mono-badge">СП 256.1325800</span></td>
                  <td>Горизонтальные трассы прокладываются на расстоянии 150–200 мм от потолка/карнизов и не ближе 100 мм от оконных/дверных проёмов и углов стен.</td>
                </tr>
                <tr>
                  <td><strong>Сила 230/400В ↔ СКС (UTP)</strong></td>
                  <td><span className="mono-badge">TIA-569 / ГОСТ Р 53246</span></td>
                  <td>При параллельной прокладке силовых кабелей (ВВГнг) и неэкранированной витой пары UTP выдерживается зазор ≥ 150–300 мм (либо металлическая перегородка в лотке). Пересечение — строго под углом 90°.</td>
                </tr>
                <tr>
                  <td><strong>Отступ от труб отопления / ГВС</strong></td>
                  <td><span className="mono-badge">ПУЭ 2.1.56</span></td>
                  <td>Не менее 100 мм при параллельной прокладке и не менее 50 мм при пересечении (либо тепловая изоляция кабеля).</td>
                </tr>
                <tr>
                  <td><strong>Отступ от газовых труб</strong></td>
                  <td><span className="mono-badge">ПУЭ 2.1.57 / СП 402</span></td>
                  <td>Не менее 400 мм при параллельной прокладке и не менее 100 мм при пересечении с газопроводом.</td>
                </tr>
                <tr>
                  <td><strong>Огнестойкость и марка кабеля</strong></td>
                  <td><span className="mono-badge">ГОСТ 31565-2012</span></td>
                  <td>Для жилых и общественных зданий в групповой прокладке применяется кабель с индексом «нг(А)-LS» (не распространяющий горение, с пониженным дымовыделением); для систем безопасности/СОУЭ — «нг(А)-FRLS».</td>
                </tr>
              </tbody>
            </table>
          )}

          {tab === 'heights' && (
            <table className="audit-table">
              <thead>
                <tr>
                  <th style={{ width: 230 }}>Оборудование / Точка</th>
                  <th style={{ width: 130 }}>Рекоменд. h</th>
                  <th>Нормативный комментарий</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Розетки 220В / RJ-45 (общие)</strong></td>
                  <td><span className="mono-badge">300 мм</span></td>
                  <td>Стандартная высота от чистового пола (СП 256 допускает до 1000 мм по дизайну/ТЗ, но в офисах/квартирах обычно 300 мм).</td>
                </tr>
                <tr>
                  <td><strong>Выключатели освещения</strong></td>
                  <td><span className="mono-badge">900 мм</span></td>
                  <td>На стороне дверной ручки на расстоянии 100–150 мм от наличника проёма (евростандарт 900 мм, старый стандарт 1500 мм).</td>
                </tr>
                <tr>
                  <td><strong>Розетки рабочей зоны / IP44</strong></td>
                  <td><span className="mono-badge">1050–1150 мм</span></td>
                  <td>Над столешницей кухни / в ванной (не ближе 600 мм от кромки ванны/душа — зона 3 по ГОСТ Р 50571.7.701, обязательно УЗО 10–30 мА).</td>
                </tr>
                <tr>
                  <td><strong>Электрощит распределительный (ЩР)</strong></td>
                  <td><span className="mono-badge">1400–1700 мм</span></td>
                  <td>Центр щита на уровне глаз (ПУЭ 7.1.28 — удобный доступ, зона обслуживания перед дверцей не менее 800 мм).</td>
                </tr>
                <tr>
                  <td><strong>Настенный шкаф 19" (ШТК)</strong></td>
                  <td><span className="mono-badge">1600–2000 мм</span></td>
                  <td>Выше уровня плеч в коридорах/подсобках, с запасом под открытие передней двери (≥ 600 мм) и свободным вводом кабелей сверху.</td>
                </tr>
                <tr>
                  <td><strong>Точка доступа Wi-Fi / Камера</strong></td>
                  <td><span className="mono-badge">2600–2800 мм</span></td>
                  <td>Потолочный монтаж (или 2200–2500 мм на стене), вдали от крупных металлических балок и силовых щитов.</td>
                </tr>
                <tr>
                  <td><strong>Считыватель СКУД / Домофон</strong></td>
                  <td><span className="mono-badge">1200–1300 мм</span></td>
                  <td>Со стороны дверной ручки на высоте 100–150 мм от края проёма.</td>
                </tr>
              </tbody>
            </table>
          )}

          {tab === 'cables' && (
            <table className="audit-table">
              <thead>
                <tr>
                  <th style={{ width: 210 }}>Линия / Кабель</th>
                  <th style={{ width: 150 }}>Ограничение</th>
                  <th>Пояснение (ПУЭ-7 / ГОСТ Р 53246 / TIA-568)</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Освещение (ВВГнг-LS 3×1.5)</strong></td>
                  <td><span className="mono-badge">Автомат ≤ 10А</span></td>
                  <td>Допустимая нагрузка до 2.2 кВт; медная жила 1.5 мм² защищается автоматом B10 / C10.</td>
                </tr>
                <tr>
                  <td><strong>Розетки (ВВГнг-LS 3×2.5)</strong></td>
                  <td><span className="mono-badge">Автомат ≤ 16А</span></td>
                  <td>Допустимая нагрузка до 3.5 кВт; строго автомат B16 / C16 (автомат C25 на 2.5 мм² пожароопасен!).</td>
                </tr>
                <tr>
                  <td><strong>Варочная / Шкаф 19" (3×4 / 5×4)</strong></td>
                  <td><span className="mono-badge">Автомат ≤ 25А</span></td>
                  <td>Выделенная линия на серверную стойку или плиту — сечение 4 мм² (до 5.5 кВт 1Ф или 16 кВт 3Ф).</td>
                </tr>
                <tr>
                  <td><strong>Витая пара UTP Cat5e / Cat6</strong></td>
                  <td><span className="mono-badge">Длина ≤ 90 м</span></td>
                  <td>Постоянная линия (Permanent Link) от патч-панели до розетки RJ-45 не должна превышать 90 м (+ до 10 м на патч-корды = 100 м канал). Свыше 90 м — ставить этажный ШТК + оптика!</td>
                </tr>
                <tr>
                  <td><strong>Минимальный радиус изгиба</strong></td>
                  <td><span className="mono-badge">4–10 × D кабеля</span></td>
                  <td>UTP Cat6: ≥ 4×D (≥ 25–30 мм); ВВГнг-LS однопроволочный: ≥ 10×D (≥ 70–90 мм); оптика: ≥ 15–20×D.</td>
                </tr>
                <tr>
                  <td><strong>Монтажный запас в смете</strong></td>
                  <td><span className="mono-badge">+10…15%</span></td>
                  <td>На разделку в шкафу/щите (коса до патч-панели), петлю в подрозетнике (150–200 мм) и обход строительных узлов.</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>

        <div className="modal-footer">
          <span className="hint-line">
            Автотрассировка RackForge Plan учитывает отступ 180 мм от стен, разделение сила/СКС ≥ 260 мм и контроль лимита UTP 90 м.
          </span>
          <button type="button" className="tool-btn primary" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
