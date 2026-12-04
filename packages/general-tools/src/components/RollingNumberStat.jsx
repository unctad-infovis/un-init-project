import RollingNumber from './RollingNumber.jsx';
import useIsVisible from '../helpers/UseIsVisible.js';
import './RollingNumberStat.css';

// The shared visual presentation around RollingNumber (label + prefix/number/suffix
// + visibility wiring + accessibility), so a count-up stat looks and behaves
// identically everywhere it's used — inside a minisite's own JSX (e.g. a report's
// "IN NUMBERS" blocks) or inside a standalone Drupal "external app" driven by
// runtime parameters. Visual language ported from 2026-global_trade_update's
// StatsStrip tile (same card/arrow/count-up language). Callers are expected to
// pass already-validated primitives; this component has no notion of a demo/
// placeholder state or of any raw/string parameter format a particular caller
// might parse its props from.
function RollingNumberStat({ value, label, prefix = '', suffix = '', decimals = 0, duration, backgroundColor, showArrow = true }) {
  const [setNode, isVisible] = useIsVisible(0.3);

  const finalText = `${prefix}${value.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;

  return (
    <div
      className={`container_rolling_number_stat${showArrow ? '' : ' no_arrow'}${isVisible ? ' is_inview' : ''}`}
      ref={setNode}
      style={backgroundColor ? { backgroundColor } : undefined}
    >
      {label && <p className="label">{label}</p>}
      <p className="value">
        {/* The animated digits are hidden from assistive tech: aria-live would
            read out every intermediate frame of the count-up. A plain,
            visually-hidden span carries the final value instead, read once. */}
        <span aria-hidden="true">
          {prefix}
          <RollingNumber target={value} decimals={decimals} duration={duration} inView={isVisible} />
          {suffix}
        </span>
        <span className="visually_hidden">{finalText}</span>
      </p>
    </div>
  );
}

export default RollingNumberStat;
