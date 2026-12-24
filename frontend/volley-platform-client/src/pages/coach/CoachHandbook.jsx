import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import blockIcon from "../../assets/handbook-icons/block.png";
import coverageIcon from "../../assets/handbook-icons/coverage.png";
import defenseIcon from "../../assets/handbook-icons/defense.png";
import floatServeIcon from "../../assets/handbook-icons/float-serve.png";
import forearmPassIcon from "../../assets/handbook-icons/forearm-pass.png";
import jumpServeIcon from "../../assets/handbook-icons/jump-serve.png";
import overheadPassIcon from "../../assets/handbook-icons/overhead-pass.png";
import receptionIcon from "../../assets/handbook-icons/reception.png";
import spikeIcon from "../../assets/handbook-icons/spike.png";
import stanceIcon from "../../assets/handbook-icons/stance.png";
import underhandServeIcon from "../../assets/handbook-icons/underhand-serve.png";
import { COACH_HANDBOOK_CARDS, getHandbookCard } from "../../data/coachHandbook";
import { axiosInstance } from "../../utils/apiClient";
import { resolveMediaUrl } from "../../utils/drillVideo";
import "./CoachHandbook.css";

const INDEX_ICONS = {
  stoezh: stanceIcon,
  "podavane-otgore": overheadPassIcon,
  "podavane-otdolu": forearmPassIcon,
  posreshtane: receptionIcon,
  "dolen-servis": underhandServeIcon,
  float: floatServeIcon,
  "skok-servis": jumpServeIcon,
  zabivane: spikeIcon,
  blok: blockIcon,
  zashtita: defenseIcon,
  pokritie: coverageIcon,
};

function HandbookIndex() {
  return (
    <div className="hbPage">
      <Link className="hbBack" to="/coach/learning">
        Към обучение
      </Link>
      <h1>Справочник на треньора</h1>
      <p className="hbLead">
        На терена отвори елемента и ползвай само „Гледай“ и „Кажи“.
      </p>
      <div className="hbIndex">
        {COACH_HANDBOOK_CARDS.map((card) => {
          return (
            <Link
              key={card.slug}
              className="hbIndexLink"
              to={`/coach/handbook/${card.slug}`}
            >
              <img className="hbIndexIcon" src={INDEX_ICONS[card.slug]} alt="" />
              <span className="hbIndexCopy">
                <strong>{card.title}</strong>
                <span className="hbIndexPurpose">{card.purpose}</span>
              </span>
              <span className="hbIndexArrow" aria-hidden="true">
                →
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function HandbookClip({ file, title }) {
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl = "";
    let cancelled = false;
    axiosInstance
      .get(`/coach/handbook/media/${file}`, { responseType: "blob" })
      .then((res) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(res.data);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  if (failed) return <p className="hbNote">Клипът не се зареди.</p>;
  if (!src) return <p className="hbNote">Клипът се зарежда.</p>;
  return (
    <video
      controls
      playsInline
      preload="metadata"
      src={src}
      aria-label={title}
      onLoadedMetadata={(event) => {
        const video = event.currentTarget;
        if (video.duration > 1.2) video.currentTime = 1;
      }}
    >
      Този браузър не пуска видео.
    </video>
  );
}

function TrainingIdeas({ clips }) {
  const [open, setOpen] = useState(false);
  if (!clips?.length) return null;
  return (
    <details
      className="hbBlock hbIdeas"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Идеи за трениране</summary>
      <p className="hbNote">
        Зални клипове с подредба на упражнението. Отвори ги, когато искаш да видиш как се тренира елементът.
      </p>
      {open ? (
        <div className="hbIdeaGrid">
          {clips.map((clip) => (
            <article key={clip.file} className="hbIdea">
              <h3>{clip.title}</h3>
              <p>{clip.text}</p>
              <HandbookClip file={clip.file} title={clip.title} />
            </article>
          ))}
        </div>
      ) : null}
    </details>
  );
}

function HandbookCard({ card }) {
  const [openError, setOpenError] = useState(card.courtErrorId);
  const [drillIds, setDrillIds] = useState({});
  const courtError = card.errors.find((item) => item.id === card.courtErrorId) || card.errors[0];

  useEffect(() => {
    let cancelled = false;
    axiosInstance
      .get("/drills")
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res.data) ? res.data : [];
        const next = {};
        const norm = (value) =>
          String(value || "")
            .replace(/[\u2014\u2013]/g, "-")
            .replace(/\s+/g, " ")
            .trim();
        card.drills.forEach((drill) => {
          const found = rows.find((row) => norm(row.title) === norm(drill.title));
          if (found?.id) next[drill.title] = found.id;
        });
        setDrillIds(next);
      })
      .catch(() => {
        if (!cancelled) setDrillIds({});
      });
    return () => {
      cancelled = true;
    };
  }, [card]);

  return (
    <div className="hbPage">
      <Link className="hbBack" to="/coach/handbook">
        Всички карти
      </Link>
      <h1>{card.title}</h1>
      <p className="hbLead">{card.purpose}</p>

      <section className="hbCourt" aria-label="На терена">
        <h2>Гледай</h2>
        <ol>
          {card.watch.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
        <h2>Кажи</h2>
        <div className="hbCues">
          {card.say.map((cue) => (
            <span key={cue} className="hbCue">
              {cue}
            </span>
          ))}
        </div>
      </section>

      <div className="hbLayout">
        <section className="hbBlock hbMedia">
          <h2>Покажи</h2>
          <p className="hbNote">Модел за техника: записът още не е заснет.</p>
          {card.exampleVideo ? (
            <>
              <video controls playsInline preload="metadata" src={card.exampleVideo}>
                Този браузър не пуска видео.
              </video>
              <p className="hbCaption">{card.exampleCaption}</p>
            </>
          ) : null}
          {card.diagram ? (
            <>
              <img src={resolveMediaUrl(card.diagram)} alt="" />
              <p className="hbCaption">{card.diagramCaption}</p>
            </>
          ) : null}
        </section>

        <section className="hbBlock">
          <h2>Ако не става</h2>
          <p>
            <strong>{courtError.title}.</strong> {courtError.fix}
          </p>
          <div className="hbErrorList">
            {card.errors.map((error) => {
              const open = openError === error.id;
              return (
                <div key={error.id}>
                  <button
                    type="button"
                    className="hbErrorBtn"
                    aria-expanded={open}
                    onClick={() => setOpenError(open ? "" : error.id)}
                  >
                    {error.title}
                  </button>
                  {open ? (
                    <div className="hbErrorBody">
                      <p>Виждаш: {error.see}</p>
                      <p>Корекция: {error.fix}</p>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        <section className="hbBlock">
          <h2>Упражнение</h2>
          {card.drills.map((drill) => {
            const id = drillIds[drill.title];
            if (!id) {
              return (
                <p key={drill.title} className="hbNote">
                  {drill.name}
                </p>
              );
            }
            return (
              <Link key={drill.title} className="hbDrill" to={`/drills/${id}`}>
                {drill.name}
              </Link>
            );
          })}
          <p className="hbNote">{card.progress}</p>
        </section>
      </div>

      <TrainingIdeas clips={card.trainingClips} />

      <details className="hbBlock hbFull">
        <summary>Пълна карта</summary>
        <h2>Изпълнение</h2>
        <ol>
          {card.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <h2>Какво следи треньорът</h2>
        <ul>
          {card.coachWatch.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <h2>Команди</h2>
        {card.cuesFromSource.length ? (
          <p>От материалите: {card.cuesFromSource.join(", ")}.</p>
        ) : (
          <p>В материалите няма готови викани команди за този елемент.</p>
        )}
        <p>На справочника: {card.cuesHandbook.join(", ")}.</p>
      </details>
    </div>
  );
}

export default function CoachHandbook() {
  const { slug } = useParams();
  if (!slug) return <HandbookIndex />;
  const card = getHandbookCard(slug);
  if (!card) {
    return (
      <div className="hbPage">
        <Link className="hbBack" to="/coach/handbook">
          Всички карти
        </Link>
        <p>Тази карта я няма в справочника.</p>
      </div>
    );
  }
  return <HandbookCard card={card} />;
}
