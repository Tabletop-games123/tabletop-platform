import { UI_THEME_OPTIONS, useUiTheme } from '../styles/theme';

export function UIKitPage() {
  const [theme, setTheme] = useUiTheme();

  return (
    <main className="ui-kit">
      <header className="ui-kit__header">
        <div>
          <h1>UI-кит платформы</h1>
          <p>Восемь универсальных примитивов и их состояния. Тема меняется только через data-theme.</p>
        </div>
        <div className="ui-kit__themes" role="group" aria-label="Тема UI-кита">
          {UI_THEME_OPTIONS.map((option) => (
            <button
              key={option.id}
              className={`ui-button${theme === option.id ? ' ui-button--primary' : ''}`}
              type="button"
              aria-pressed={theme === option.id}
              onClick={() => setTheme(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </header>

      <div className="ui-kit__layout">
        <section className="ui-kit__section" aria-labelledby="ui-kit-canvas">
          <h2 id="ui-kit-canvas">Canvas</h2>
          <p>Фон приложения и рабочей зоны.</p>
          <div className="ui-kit__canvas">Canvas · свет и фактура темы</div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-surface">
          <h2 id="ui-kit-surface">Surface</h2>
          <p>Панели, модалки и карточки лобби.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><div className="ui-surface ui-kit__surface--default">Обычная поверхность</div><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><div className="ui-surface ui-kit__surface--active is-active">Активная</div><span className="ui-kit__label">active</span></div>
          </div>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-tile">
          <h2 id="ui-kit-tile">GameTile</h2>
          <p>Плитки слов и карточки игр: default, hover, pressed, played, disabled.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><div className="ui-game-tile">Слово</div><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><div className="ui-game-tile is-hover">Слово</div><span className="ui-kit__label">hover</span></div>
            <div className="ui-kit__sample"><div className="ui-game-tile is-pressed">Слово</div><span className="ui-kit__label">pressed</span></div>
            <div className="ui-kit__sample"><div className="ui-game-tile is-played">Слово</div><span className="ui-kit__label">played</span></div>
            <div className="ui-kit__sample"><div className="ui-game-tile is-disabled">Слово</div><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-input">
          <h2 id="ui-kit-input">ActionInput</h2>
          <p>Поле с кнопкой отправки.</p>
          <div className="ui-kit__column">
            <div className="ui-kit__sample"><div className="ui-action-input">
              <input className="ui-action-input__field" defaultValue="Подсказка и число" aria-label="Пример подсказки" />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button">Передать</button>
            </div><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-focused">
              <input className="ui-action-input__field" defaultValue="Фокус" aria-label="Фокус" />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button">Передать</button>
            </div><span className="ui-kit__label">focus-visible / focus-within</span></div>
            <div className="ui-kit__sample"><div className="ui-action-input is-disabled">
              <input className="ui-action-input__field" defaultValue="Недоступно" aria-label="Недоступно" disabled />
              <button className="ui-button ui-button--primary ui-action-input__submit" type="button" disabled>Передать</button>
            </div><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-button">
          <h2 id="ui-kit-button">Button</h2>
          <p>Действия, иконочные кнопки и состояния.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><button className="ui-button" type="button">Обычная</button><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><button className="ui-button is-hover" type="button">Hover</button><span className="ui-kit__label">hover</span></div>
            <div className="ui-kit__sample"><button className="ui-button is-pressed" type="button">Pressed</button><span className="ui-kit__label">active</span></div>
            <div className="ui-kit__sample"><button className="ui-button ui-button--primary" type="button">Primary</button><span className="ui-kit__label">primary</span></div>
            <div className="ui-kit__sample"><button className="ui-button" type="button" disabled>Disabled</button><span className="ui-kit__label">disabled</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-chip">
          <h2 id="ui-kit-chip">Chip / Badge</h2>
          <p>Код комнаты, режим и статус хода.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><span className="ui-chip">CASUAL · DEMO</span><span className="ui-kit__label">default</span></div>
            <div className="ui-kit__sample"><span className="ui-chip is-active">ХОД</span><span className="ui-kit__label">active</span></div>
            <div className="ui-kit__sample"><span className="ui-chip">CODE · ABC123</span><span className="ui-kit__label">meta</span></div>
          </div>
        </section>

        <section className="ui-kit__section" aria-labelledby="ui-kit-metric">
          <h2 id="ui-kit-metric">Metric</h2>
          <p>Таймер и крупные счётчики.</p>
          <div className="ui-kit__row">
            <div className="ui-kit__sample"><span className="ui-metric ui-metric--timer">1:59</span><span className="ui-kit__label">timer</span></div>
            <div className="ui-kit__sample"><span className="ui-metric ui-metric--score">10</span><span className="ui-kit__label">score</span></div>
          </div>
        </section>

        <section className="ui-kit__section ui-kit__section--wide" aria-labelledby="ui-kit-divider">
          <h2 id="ui-kit-divider">Divider &amp; Focus</h2>
          <p>Разделитель и focus-visible.</p>
          <hr className="ui-divider" />
          <button className="ui-kit__focus" type="button">Focus ring</button>
        </section>
      </div>
    </main>
  );
}
