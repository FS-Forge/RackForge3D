import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Cable,
  Compass,
  FileText,
  Globe,
  HelpCircle,
  Keyboard,
  Layers,
  Move,
  Play,
  X,
} from 'lucide-react';

interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
  onStartTour: () => void;
}

const GUIDE_CARDS = [
  {
    icon: Layers,
    title: '1. Установка оборудования',
    text: 'Раскройте категорию слева (есть фильтры С PoE / Без PoE и L1 / L2 / L3). Перетащите модель мышью прямо на юнит в 2D/3D, кликните по слоту или нажмите «+» для автоустановки. Кнопка «+ Своя модель» создаёт любое нестандартное устройство.',
  },
  {
    icon: Cable,
    title: '2. Кабели и массовый патч (1–24)',
    text: 'Кликните по порту А, затем по совместимому порту Б — на один порт подключается строго один кабель. Для быстрой расшивки патч-панелей используйте кнопку «Патч диапазоном» во вкладке «Кабели».',
  },
  {
    icon: Move,
    title: '3. Перемещение и консольная полка',
    text: 'Двойной клик (2×ЛКМ) по любому устройству включает режим переноса по юнитам или по всей площади полки 1U. В 2D-режиме устройства также перетаскиваются мышью.',
  },
  {
    icon: FileText,
    title: '4. Паспорт (ТТХ) и меню по ПКМ',
    text: 'Короткий правый клик по оборудованию в 2D или 3D открывает контекстное меню и реальные паспортные характеристики (матрица, бюджет PoE, CPU/RAM, габариты, охлаждение).',
  },
  {
    icon: Compass,
    title: '5. Навигация в 2D, 3D и ГОСТ',
    text: 'Колесо мыши приближает ровно к точке под курсором во всех режимах. В 3D справа вверху — 3D-шар осей и круглые кнопки видов в стиле Blender. В 2D — центровка Фронт / Оба / Тыл.',
  },
  {
    icon: Globe,
    title: '6. Выдача заказчику и ГОСТ',
    text: 'Вкладка «Чертёж ГОСТ» формирует векторный чертёж с основной надписью Формы 3 (SVG / PNG / PDF). В меню «Файл / Экспорт» доступен автономный оффлайн-HTML просмотрщик для заказчика.',
  },
];

const SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: 'Ctrl + Z', desc: 'Отменить последнее действие (до 50 шагов, работает в RU и EN раскладке)' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: 'Повторить отменённое действие' },
  { keys: '2×ЛКМ по устройству', desc: 'Переместить устройство на другой юнит или точку полки' },
  { keys: 'Короткий ПКМ по устройству', desc: 'Открыть контекстное меню и паспорт ТТХ' },
  { keys: 'ПКМ + перетаскивание (в 3D)', desc: 'Панорамирование 3D-камеры' },
  { keys: 'Колесо мыши', desc: 'Плавный зум к позиции курсора (2D, 3D, ГОСТ)' },
  { keys: 'Delete / Backspace', desc: 'Удалить выделенное устройство или кабель' },
  { keys: 'Esc', desc: 'Отменить установку, перемещение, прокладку кабеля или закрыть окно' },
];

export const HelpGuideModal: React.FC<HelpGuideModalProps> = ({
  open,
  onClose,
  onStartTour,
}) => {
  const [tab, setTab] = useState<'guide' | 'keys'>('guide');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="update-modal-backdrop" onClick={onClose}>
      <div className="help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="update-modal-header">
          <div className="update-modal-title">
            <HelpCircle size={16} />
            <span>Быстрый старт и справка RackForge 3D</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} title="Закрыть (Esc)">
            <X size={15} />
          </button>
        </div>

        <div className="help-tabs-bar">
          <button
            type="button"
            className={`seg-btn ${tab === 'guide' ? 'active' : ''}`}
            onClick={() => setTab('guide')}
          >
            <BookOpen size={13} />
            Основные приёмы
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'keys' ? 'active' : ''}`}
            onClick={() => setTab('keys')}
          >
            <Keyboard size={13} />
            Горячие клавиши и мышь
          </button>
        </div>

        <div className="help-modal-body">
          {tab === 'guide' ? (
            <div className="help-cards-grid">
              {GUIDE_CARDS.map((card) => {
                const Icon = card.icon;
                return (
                  <div key={card.title} className="help-card">
                    <div className="help-card-head">
                      <span className="help-card-icon">
                        <Icon size={15} />
                      </span>
                      <strong>{card.title}</strong>
                    </div>
                    <p>{card.text}</p>
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="specs-table">
              <tbody>
                {SHORTCUTS.map((s) => (
                  <tr key={s.keys}>
                    <th>
                      <kbd className="help-kbd">{s.keys}</kbd>
                    </th>
                    <td>{s.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="update-modal-footer">
          <button
            type="button"
            className="tool-btn primary"
            onClick={() => {
              onClose();
              onStartTour();
            }}
          >
            <Play size={13} />
            Пройти интерактивный тур (6 шагов)
          </button>
          <button type="button" className="tool-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};

interface TourStep {
  selector: string;
  title: string;
  text: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    selector: '[data-tour="left-panel"]',
    title: 'Шаг 1 / 6 — Каталог, настройки стойки и кабели',
    text: 'Слева расположены каталог оборудования (с фильтрами PoE и L1/L2/L3 и конструктором своих моделей), параметры шкафа (включая шаблоны 24U и 47U) и панель кабелей с массовым патчем 1–24.',
  },
  {
    selector: '[data-tour="mode-tabs"]',
    title: 'Шаг 2 / 6 — Переключение рабочих режимов',
    text: 'Переключайтесь между 2D-сборкой (Front/Rear), 3D-видом, режимом трассировки кабелей (X-Ray) и векторным чертежом по ГОСТ.',
  },
  {
    selector: '[data-tour="viewport-area"]',
    title: 'Шаг 3 / 6 — Рабочая сцена',
    text: 'Вращайте и приближайте к курсору колесом мыши. Короткий правый клик по устройству открывает меню и паспорт ТТХ, двойной клик — перемещает устройство.',
  },
  {
    selector: '[data-tour="right-panel"]',
    title: 'Шаг 4 / 6 — Инспектор устройства и портов',
    text: 'При выборе устройства справа можно изменить маркировку, позицию, сторону крепления, конфигурацию дисков сервера, открыть ТТХ и быстро соединить порты.',
  },
  {
    selector: '[data-tour="file-menu"]',
    title: 'Шаг 5 / 6 — Меню «Файл / Экспорт»',
    text: 'Здесь собраны сохранение/открытие JSON-проекта, выгрузка автономного оффлайн-HTML просмотрщика для заказчика, скриншот 3D PNG и спецификация BOM / CSV.',
  },
  {
    selector: '[data-tour="update-btn"]',
    title: 'Шаг 6 / 6 — Быстрые обновления и история версий',
    text: 'Кнопка «Обновить» проверяет новые релизы на GitHub, скачивает быстрые обновления кода без переустановки EXE и хранит понятный журнал изменений.',
  },
];

export const InteractiveTourOverlay: React.FC<{
  active: boolean;
  onFinish: () => void;
}> = ({ active, onFinish }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!active) {
      setStepIdx(0);
      return;
    }
    const updateHighlight = () => {
      const step = TOUR_STEPS[stepIdx];
      const el = step ? document.querySelector(step.selector) : null;
      setRect(el ? el.getBoundingClientRect() : null);
    };
    updateHighlight();
    window.addEventListener('resize', updateHighlight);
    return () => window.removeEventListener('resize', updateHighlight);
  }, [active, stepIdx]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFinish();
      else if (e.key === 'ArrowRight') {
        if (stepIdx < TOUR_STEPS.length - 1) setStepIdx((i) => i + 1);
        else onFinish();
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        setStepIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, stepIdx, onFinish]);

  if (!active) return null;
  const step = TOUR_STEPS[stepIdx];

  // Position tooltip card cleanly near the highlighted target without clipping off-screen
  const cardW = 360;
  const cardH = 175;
  let cardLeft = Math.round((window.innerWidth - cardW) / 2);
  let cardTop = Math.round((window.innerHeight - cardH) / 2);

  if (rect) {
    if (rect.bottom + cardH + 24 < window.innerHeight) {
      cardTop = Math.round(rect.bottom + 14);
      cardLeft = Math.round(
        Math.max(16, Math.min(window.innerWidth - cardW - 16, rect.left + rect.width / 2 - cardW / 2))
      );
    } else if (rect.right + cardW + 24 < window.innerWidth) {
      cardLeft = Math.round(rect.right + 16);
      cardTop = Math.round(Math.max(70, Math.min(window.innerHeight - cardH - 16, rect.top + 30)));
    } else if (rect.left - cardW - 24 > 0) {
      cardLeft = Math.round(rect.left - cardW - 16);
      cardTop = Math.round(Math.max(70, Math.min(window.innerHeight - cardH - 16, rect.top + 30)));
    }
  }

  return (
    <div className="tour-overlay" onClick={onFinish}>
      {rect && (
        <div
          className="tour-spotlight"
          style={{
            left: `${rect.left - 4}px`,
            top: `${rect.top - 4}px`,
            width: `${rect.width + 8}px`,
            height: `${rect.height + 8}px`,
          }}
        />
      )}
      <div
        className="tour-card"
        style={{ left: `${cardLeft}px`, top: `${cardTop}px`, width: `${cardW}px` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="tour-card-head">
          <strong>{step.title}</strong>
          <button type="button" className="icon-btn" onClick={onFinish} title="Закрыть тур">
            <X size={14} />
          </button>
        </div>
        <p className="tour-card-text">{step.text}</p>
        <div className="tour-card-footer">
          <button type="button" className="tool-btn" onClick={onFinish}>
            Пропустить
          </button>
          <div className="tour-card-nav">
            {stepIdx > 0 && (
              <button
                type="button"
                className="tool-btn"
                onClick={() => setStepIdx((i) => i - 1)}
              >
                Назад
              </button>
            )}
            <button
              type="button"
              className="tool-btn primary"
              onClick={() => {
                if (stepIdx < TOUR_STEPS.length - 1) setStepIdx((i) => i + 1);
                else onFinish();
              }}
            >
              {stepIdx < TOUR_STEPS.length - 1 ? 'Далее' : 'Готово'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
