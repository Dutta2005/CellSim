/**
 * Map legend.
 *
 * Always present: with two series on the plot, identity may never rest on
 * colour alone, and the map's direct "Actual" / "Estimated" labels are the
 * second half of that guarantee.
 */

export function Legend() {
  return (
    <div className="legend">
      <span className="legend-item truth">
        <span className="legend-swatch solid" aria-hidden="true" />
        <span className="legend-text">Actual position</span>
      </span>
      <span className="legend-item estimate">
        <span className="legend-swatch dashed" aria-hidden="true" />
        <span className="legend-text">Trilaterated estimate</span>
      </span>
      <span className="legend-item critical">
        <span className="legend-swatch dashed" aria-hidden="true" />
        <span className="legend-text">Position error</span>
      </span>
      <span className="legend-item truth">
        <span className="legend-swatch dot" aria-hidden="true" />
        <span className="legend-text">Serving cell</span>
      </span>
      <span className="legend-item neutral">
        <span className="legend-swatch ring" aria-hidden="true" />
        <span className="legend-text">Neighbour / idle cell</span>
      </span>
    </div>
  );
}
