import { Icon } from '../components/Icon';

interface HomePageProps {
  onPlay: () => void;
}

const PREVIEW_CARDS = [
  'Маяк', 'Орбита', 'Кадр', 'Волна', 'Портал',
  'Агент', 'Сигнал', 'Комета', 'Башня', 'Ритм',
  'Тайник', 'Модуль', 'Искра', 'Атлас', 'Вектор',
  'Шифр', 'Берег', 'Дракон', 'Канал', 'Мост',
  'Эхо', 'Гранит', 'Спутник', 'Арка', 'Факел',
];

export function HomePage({ onPlay }: HomePageProps) {
  return (
    <div className="home-page">
      <header className="home-nav">
        <a className="home-logo" href="/" aria-label="Tabletop, главная">
          <span className="home-logo__mark">T</span>
          <span>TABLETOP</span>
        </a>
        <div className="home-nav__status"><span /> Ранний прототип</div>
        <button className="home-nav__play" type="button" onClick={onPlay}>
          Играть <Icon name="arrow" size={17} />
        </button>
      </header>

      <main>
        <section className="home-hero">
          <div className="home-hero__copy">
            <div className="home-kicker"><Icon name="spark" size={16} /> Настолки для своих</div>
            <h1>Собери компанию.<br /><span>Стол уже готов.</span></h1>
            <p>Быстрые партии по одной ссылке. Без регистрации, установки и лишнего шума — с телефона или компьютера.</p>
            <div className="home-hero__actions">
              <button className="home-primary-cta" type="button" onClick={onPlay}>
                Создать комнату <Icon name="arrow" />
              </button>
              <span>Первая игра уже доступна</span>
            </div>
            <ul className="home-benefits">
              <li><Icon name="check" size={15} /> Вход по нику</li>
              <li><Icon name="check" size={15} /> Одна ссылка</li>
              <li><Icon name="check" size={15} /> ПК + мобильный</li>
            </ul>
          </div>

          <div className="home-preview" aria-label="Превью поля Codenames">
            <div className="home-preview__glow" />
            <div className="home-preview__window">
              <div className="home-preview__top">
                <span className="home-preview__room">КОМНАТА · A7K2</span>
                <span className="home-preview__timer">01:24</span>
              </div>
              <div className="home-preview__score">
                <div className="is-red"><span>Красные</span><strong>8</strong></div>
                <span>Ход красных</span>
                <div className="is-blue"><strong>7</strong><span>Синие</span></div>
              </div>
              <div className="home-preview__clue">Подсказка <strong>Космос</strong><span>3</span></div>
              <div className="home-preview__grid" aria-hidden="true">
                {PREVIEW_CARDS.map((word, index) => {
                  const kind = [0, 4, 6, 13, 18, 22].includes(index)
                    ? 'red'
                    : [2, 8, 11, 16, 20].includes(index)
                      ? 'blue'
                      : [7, 19].includes(index)
                        ? 'neutral'
                        : 'closed';
                  return <span className={`home-preview-card is-${kind}`} key={word}>{word}</span>;
                })}
              </div>
              <div className="home-preview__dock"><span>Выбрано</span><strong>Орбита</strong><button type="button" tabIndex={-1}>Открыть</button></div>
            </div>
          </div>
        </section>

        <section className="home-games">
          <div className="home-section-heading">
            <div><span>ИГРОВАЯ ПОЛКА</span><h2>Выберите следующую партию</h2></div>
            <p>Комната останется той же при смене игры.</p>
          </div>
          <div className="home-game-grid">
            <button className="home-game-card is-featured" type="button" onClick={onPlay}>
              <div className="home-game-card__art home-game-card__art--codenames">
                <span>АГЕНТ</span><span>КОД</span><span>МАЯК</span>
                <div className="home-game-card__badge">Доступно</div>
              </div>
              <div className="home-game-card__body">
                <div><h3>Кодовые слова</h3><span>4–8 игроков · Команды</span></div>
                <Icon name="arrow" />
              </div>
            </button>
            <article className="home-game-card is-soon">
              <div className="home-game-card__art home-game-card__art--alias"><strong>60</strong><span>секунд на объяснение</span><div className="home-game-card__badge">Скоро</div></div>
              <div className="home-game-card__body"><div><h3>Объясняй</h3><span>4+ игроков · На скорость</span></div></div>
            </article>
            <article className="home-game-card is-soon">
              <div className="home-game-card__art home-game-card__art--shelter"><span>УБЕЖИЩЕ</span><strong>07</strong><div className="home-game-card__badge">Скоро</div></div>
              <div className="home-game-card__body"><div><h3>Убежище</h3><span>4+ игроков · Переговоры</span></div></div>
            </article>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <span>TABLETOP · 2026</span>
        <span>Сейчас доступна локальная демо-партия. Онлайн-комнаты — следующий этап.</span>
      </footer>
    </div>
  );
}
