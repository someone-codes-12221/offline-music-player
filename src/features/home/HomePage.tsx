import { ArrowUpRight, Clock3, Disc3, Headphones } from 'lucide-react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../../components/common/EmptyState';
import { SectionHeading } from '../../components/common/SectionHeading';
import { getGreeting } from '../../utils/greeting';
import './home.css';

export function HomePage() {
  return (
    <div className="page page-enter home-page">
      <div className="home-intro">
        <p className="eyebrow">A SPACE FOR WHAT YOU LOVE</p>
        <p className="home-greeting">{getGreeting()}.</p>
      </div>

      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero__copy">
          <p className="hero-index">01 / YOUR COLLECTION</p>
          <h1 id="home-title">
            Music,
            <br />
            <span>on your terms.</span>
          </h1>
          <p className="home-hero__description">
            A quieter place for the music you keep close. No feeds, no noise,
            just your own collection.
          </p>
          <Link className="text-link" to="/library">
            Explore your library
            <ArrowUpRight size={16} strokeWidth={1.8} aria-hidden="true" />
          </Link>
        </div>

        <div className="hero-art" aria-hidden="true">
          <div className="hero-art__orbit hero-art__orbit--outer" />
          <div className="hero-art__orbit hero-art__orbit--middle" />
          <div className="hero-art__orbit hero-art__orbit--inner" />
          <div className="hero-art__core">
            <Disc3 size={34} strokeWidth={1.05} />
          </div>
          <span className="hero-art__marker hero-art__marker--one" />
          <span className="hero-art__marker hero-art__marker--two" />
          <span className="hero-art__caption">LOCAL / PERSONAL / YOURS</span>
        </div>
      </section>

      <section className="home-section" aria-labelledby="recently-played-title">
        <SectionHeading
          id="recently-played-title"
          eyebrow="YOUR LISTENING"
          title="Recently played"
          meta="HISTORY"
        />
        <EmptyState
          icon={Headphones}
          title="Your listening starts here"
          description="Played music will find its place here when playback is added."
        />
      </section>

      <section className="home-section home-section--last" aria-labelledby="recently-added-title">
        <SectionHeading
          id="recently-added-title"
          eyebrow="FRESHLY FOUND"
          title="Recently added"
          meta="COLLECTION"
        />
        <EmptyState
          icon={Clock3}
          title="Nothing new just yet"
          description="New music from your local collection will appear here once library access is implemented."
          variant="artwork"
        />
      </section>
    </div>
  );
}
