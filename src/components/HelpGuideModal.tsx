import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Building2,
  Cable,
  Compass,
  FileText,
  Flame,
  Globe,
  HelpCircle,
  Keyboard,
  Layers,
  Move,
  Play,
  Sparkles,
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
    title: '1. Установка оборудования и свои модели',
    text: 'Раскройте категорию слева (есть фильтры С PoE / Без PoE и L1 / L2 / L3). Перетащите модель мышью прямо на юнит в 2D/3D, кликните по слоту или нажмите «+» для автоустановки. Кнопка «+ Своя модель» создаёт любое нестандартное устройство.',
  },
  {
    icon: Cable,
    title: '2. Кабели, X-Ray и массовый патч',
    text: 'Кликните по порту А, затем по совместимому порту Б. Для групповой коммутации зажмите Shift + ЛКМ (диапазон) или Ctrl + ЛКМ (точечный выбор) и нажмите Enter, либо используйте «Патч диапазоном 1–24» во вкладке «Кабели».',
  },
  {
    icon: Move,
    title: '3. Перемещение и консольные полки',
    text: 'Двойной клик (2×ЛКМ) по любому устройству включает режим переноса по юнитам или по всей площади полки 1U. В 2D-режиме устройства также свободно перетаскиваются мышью.',
  },
  {
    icon: FileText,
    title: '4. Паспорт ТТХ и стикеры по ПКМ',
    text: 'Короткий правый клик по устройству или шкафу в ЦОД открывает контекстное меню: паспортные характеристики (PoE, матрица, CPU/RAM, глубина) и добавление стикера-заметки. Видимость всех стикеров переключается кнопкой «Стикеры» в шапке.',
  },
  {
    icon: Flame,
    title: '5. 3D-теплокарта, Аудит и Автокомпоновка',
    text: 'Кнопка «Теплокарта» рассчитывает нагрев по юнитам, тепловыделение (кВт / БТЕ/ч) и поток воздуха. Кнопка «Аудит» проверяет глубину шкафа (+110 мм под кабели), вводной автомат, ИБП (cos φ), PoE-бюджет и предлагает «Автокомпоновку шкафа».',
  },
  {
    icon: Building2,
    title: '6. Режим «Зал ЦОД»',
    text: 'Собирайте машинный зал из нескольких шкафов в 2 ряда (холодный коридор), добавляйте межрядные кондиционеры и ИБП, прокладывайте межшкафные магистрали по верхнему кабельросту и редактируйте любой шкаф внутри зала.',
  },
  {
    icon: Compass,
    title: '7. Навигация и Менеджер проектов',
    text: 'Колесо мыши приближает к точке под курсором во всех режимах. В 3D справа вверху — 3D-шар осей и кнопки видов. Кнопка «Проекты» открывает локальную базу проектов с папками, шаблонами и автосохранением.',
  },
  {
    icon: Globe,
    title: '8. Выдача заказчику: ГОСТ, .xlsx и .html',
    text: 'Вкладка «Чертёж ГОСТ» строит чертёж с рамкой Формы 3 (.svg / .png / .pdf). В меню «Файл / Экспорт» доступны смета (.xlsx) с формулами, лист бирок кабелей А4 и автономный оффлайн-просмотрщик (.html).',
  },
];

const SHORTCUTS: { keys: string; desc: string }[] = [
  { keys: 'Ctrl + S', desc: 'Сохранить проект в локальную базу (работает в RU и EN раскладке)' },
  { keys: 'Ctrl + Z', desc: 'Отменить последнее действие (до 50 шагов)' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: 'Повторить отменённое действие' },
  { keys: '2×ЛКМ по устройству', desc: 'Переместить устройство на другой юнит или точку полки' },
  { keys: 'Короткий ПКМ по устройству / шкафу', desc: 'Открыть контекстное меню, паспорт ТТХ и стикер-заметку' },
  { keys: 'Shift + ЛКМ / Ctrl + ЛКМ по портам', desc: 'Выбрать группу портов; Enter — соединить выбранные порты' },
  { keys: 'ПКМ + перетаскивание (в 3D)', desc: 'Панорамирование 3D-камеры' },
  { keys: 'Колесо мыши', desc: 'Плавный зум к позиции курсора (2D, 3D, ГОСТ, ЦОД)' },
  { keys: 'Delete / Backspace', desc: 'Удалить выделенное устройство или кабель' },
  { keys: 'Esc', desc: 'Отменить установку, перемещение, трассировку или закрыть окно' },
  { keys: '← / → (во время тура)', desc: 'Переключение шагов интерактивного тура' },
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
            Пройти интерактивный тур (8 шагов)
          </button>
          <button type="button" className="tool-btn" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
};

export interface TourStep {
  selector: string;
  title: string;
  text: string;
}

const RACK_TOUR_STEPS: TourStep[] = [
  {
    selector: '[data-tour="left-panel"]',
    title: 'Шаг 1 / 8 — Каталог, шкаф и кабели',
    text: 'Слева собраны каталог оборудования (фильтры PoE и L1/L2/L3, конструктор своих моделей), параметры шкафа (18U–47U, настенные/напольные) и панель кабелей с массовым патчем 1–24.',
  },
  {
    selector: '[data-tour="mode-tabs"]',
    title: 'Шаг 2 / 8 — Рабочие режимы',
    text: 'Переключайтесь между 2D-сборкой (Фронт/Тыл), 3D-видом, трассировкой кабелей (X-Ray), векторным чертежом ГОСТ и режимом машинного зала «Зал ЦОД».',
  },
  {
    selector: '[data-tour="viewport-area"]',
    title: 'Шаг 3 / 8 — Рабочая сцена',
    text: 'Перетаскивайте модели из каталога прямо на юниты, крутите камеру ЛКМ и приближайте к курсору колесом. Двойной клик (2×ЛКМ) переносит устройство, короткий ПКМ открывает паспорт ТТХ и стикер-заметку.',
  },
  {
    selector: '[data-tour="rack-analysis-btns"]',
    title: 'Шаг 4 / 8 — Теплокарта, Стикеры и Аудит',
    text: 'Включайте 3D-теплокарту охлаждения, отображение стикеров-заметок и Инженерный аудит: контроль глубины шкафа (+110 мм под кабели), вводного автомата, ИБП, PoE-бюджета и кнопку «Автокомпоновка шкафа».',
  },
  {
    selector: '[data-tour="right-panel"]',
    title: 'Шаг 5 / 8 — Инспектор устройства',
    text: 'Справа редактируются маркировка, юнит, сторона крепления, диски сервера, IP/VLAN, заметки и прямое подключение портов.',
  },
  {
    selector: '[data-tour="file-menu"]',
    title: 'Шаг 6 / 8 — Меню «Файл / Экспорт»',
    text: 'Выгружайте автономный оффлайн-просмотрщик (.html) для заказчика, смету (.xlsx) с ценами и формулами, лист бирок кабелей А4, скриншот 3D (.png) и проект (.json).',
  },
  {
    selector: '[data-tour="update-btn"]',
    title: 'Шаг 7 / 8 — Обновления и журнал версий',
    text: 'Кнопка «Обновить» проверяет новые релизы на GitHub, скачивает горячие обновления без переустановки и показывает историю изменений.',
  },
  {
    selector: '[data-tour="help-btn"]',
    title: 'Шаг 8 / 8 — Справка и клавиши всегда под рукой',
    text: 'Если понадобится освежить горячие клавиши, посмотреть шпаргалку по всем приёмам или снова пройти этот тур — ищите их здесь по кнопке «?».',
  },
];

export const InteractiveTourOverlay: React.FC<{
  active: boolean;
  steps?: TourStep[];
  onFinish: () => void;
}> = ({ active, steps = RACK_TOUR_STEPS, onFinish }) => {
  const [stepIdx, setStepIdx] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!active) {
      setStepIdx(0);
      return;
    }
    const updateHighlight = () => {
      const step = steps[stepIdx];
      const el = step ? document.querySelector(step.selector) : null;
      setRect(el ? el.getBoundingClientRect() : null);
    };
    updateHighlight();
    window.addEventListener('resize', updateHighlight);
    return () => window.removeEventListener('resize', updateHighlight);
  }, [active, stepIdx, steps]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFinish();
      else if (e.key === 'ArrowRight') {
        if (stepIdx < steps.length - 1) setStepIdx((i) => i + 1);
        else onFinish();
      } else if (e.key === 'ArrowLeft' && stepIdx > 0) {
        setStepIdx((i) => i - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, stepIdx, steps.length, onFinish]);

  if (!active) return null;
  const step = steps[stepIdx] ?? steps[0];
  if (!step) return null;

  // Position tooltip card cleanly near the highlighted target without clipping off-screen
  const cardW = 370;
  const cardH = 185;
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
                if (stepIdx < steps.length - 1) setStepIdx((i) => i + 1);
                else onFinish();
              }}
            >
              {stepIdx < steps.length - 1 ? 'Далее' : 'Готово'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/** Compact first-launch tour invitation dialog (shown once per module, persisted in localStorage) */
export const FirstLaunchTourPrompt: React.FC<{
  open: boolean;
  title: string;
  description: string;
  stepsCount: number;
  onStart: () => void;
  onDismiss: () => void;
}> = ({ open, title, description, stepsCount, onStart, onDismiss }) => {
  if (!open) return null;
  return (
    <div className="update-modal-backdrop" onClick={onDismiss}>
      <div
        className="help-modal"
        style={{ maxWidth: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="update-modal-header">
          <div className="update-modal-title">
            <Sparkles size={16} style={{ color: '#f59e0b' }} />
            <span>{title}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onDismiss} title="Пропустить">
            <X size={15} />
          </button>
        </div>
        <div className="help-modal-body" style={{ padding: '14px 16px' }}>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
            {description}
          </p>
        </div>
        <div className="update-modal-footer">
          <button type="button" className="tool-btn" onClick={onDismiss}>
            Пропустить
          </button>
          <button type="button" className="tool-btn primary" onClick={onStart}>
            <Play size={13} />
            Пройти тур ({stepsCount} шагов)
          </button>
        </div>
      </div>
    </div>
  );
};
