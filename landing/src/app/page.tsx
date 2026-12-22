import Nav from "../components/Nav";
import Hero from "../components/Hero";
import StorySection from "../components/StorySection";
import FeaturesSection from "../components/FeaturesSection";
import CompareSection from "../components/CompareSection";
import CtaSection from "../components/CtaSection";
import Footer from "../components/Footer";
import FloatingPill from "../components/FloatingPill";

export default function Home() {
  return (
    <main>
      <Nav />
      <Hero />
      <StorySection />
      <FeaturesSection />
      <CompareSection />
      <CtaSection />
      <Footer />
      <FloatingPill />
    </main>
  );
}
