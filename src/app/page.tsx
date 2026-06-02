import React from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';

const CircleDropper = dynamic(() => import('./components/CircleDropper'), {
  ssr: false,
});

const sbrScreenshots = [
  {
    src: '/projects/sbr/sbr-01-lobby.png',
    title: 'Lobby and rule loop',
    caption: 'A compact menu introduces the shoot, block, reload triangle over the live arena.',
  },
  {
    src: '/projects/sbr/sbr-02-solo-drill-lane.png',
    title: 'Readable combat lane',
    caption: 'The solo drill uses color-coded aim guides, state panels, and mobile-first controls.',
  },
  {
    src: '/projects/sbr/sbr-03-clean-punish.png',
    title: 'Clean punish feedback',
    caption: 'Hit sparks, ammo state, and exchange text reinforce why the read won.',
  },
];

const Page: React.FC = () => {
  return (
    <main id="main-content" className="portfolio-shell">
      <CircleDropper />

      <section className="portfolio-hero" aria-labelledby="portfolio-title">
        <p className="eyebrow">Selected Work</p>
        <h1 id="portfolio-title">Griffin Jack</h1>
        <p className="hero-copy">
          Interactive systems, game prototypes, and tooling shaped around clear player feedback.
        </p>
      </section>

      <section className="project-feature" aria-labelledby="sbr-title">
        <div className="project-copy">
          <p className="eyebrow">Godot Game Prototype</p>
          <h2 id="sbr-title">Shoot Block Reload</h2>
          <p>
            A competitive LAN dueler built around fast commitments, readable counters, and a small
            ruleset that stays legible under pressure.
          </p>
          <dl className="project-facts" aria-label="Shoot Block Reload project details">
            <div>
              <dt>Engine</dt>
              <dd>Godot 4</dd>
            </div>
            <div>
              <dt>Focus</dt>
              <dd>Combat readability</dd>
            </div>
            <div>
              <dt>Mode</dt>
              <dd>Solo drill + LAN duel</dd>
            </div>
          </dl>
        </div>

        <div className="screenshots-grid" aria-label="Shoot Block Reload screenshots">
          {sbrScreenshots.map((shot, index) => (
            <figure className={`screenshot-card ${index === 0 ? 'screenshot-card-featured' : ''}`} key={shot.src}>
              <Image
                src={shot.src}
                alt={`Shoot Block Reload screenshot: ${shot.title}`}
                width={1920}
                height={1080}
                priority={index === 0}
                sizes={index === 0 ? '(max-width: 880px) 100vw, 760px' : '(max-width: 880px) 100vw, 360px'}
              />
              <figcaption>
                <strong>{shot.title}</strong>
                <span>{shot.caption}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    </main>
  );
};

export default Page;
