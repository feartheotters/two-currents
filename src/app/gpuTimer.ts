/* ================================================================== */
/*  How long the graphics chip takes to draw a frame. Chromium tells;  */
/*  Safari does not, so everything here answers null there.            */
/* ================================================================== */

/** The parts of EXT_disjoint_timer_query_webgl2 used here. */
interface TimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Answers come a few frames late. If this many are outstanding, skip a frame rather than pile up more. */
const MOST_WAITING = 8;

export class GpuTimer {
  private readonly gl: WebGL2RenderingContext;
  private readonly extension: TimerExtension | null;
  private readonly waiting: WebGLQuery[] = [];
  private open = false;

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.gl = gl as WebGL2RenderingContext;
    this.extension = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  /** Call just before the frame's drawing. */
  begin(): void {
    if (!this.extension || this.waiting.length >= MOST_WAITING) return;
    const query = this.gl.createQuery();
    if (!query) return;
    this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, query);
    this.waiting.push(query);
    this.open = true;
  }

  /** Call just after it. */
  end(): void {
    if (!this.extension || !this.open) return;
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
    this.open = false;
  }

  /** The oldest answer that has arrived since last asked, ms, or null. Call once a frame, after `end`. */
  take(): number | null {
    const { gl, extension } = this;
    if (!extension) return null;
    // The chip changed speed or was taken away part-way. Nothing measured across that means anything.
    if (gl.getParameter(extension.GPU_DISJOINT_EXT)) {
      for (const query of this.waiting.splice(0)) gl.deleteQuery(query);
      return null;
    }
    const oldest = this.waiting[0];
    if (!oldest || !gl.getQueryParameter(oldest, gl.QUERY_RESULT_AVAILABLE)) return null;
    this.waiting.shift();
    const ms = Number(gl.getQueryParameter(oldest, gl.QUERY_RESULT)) / 1e6;
    gl.deleteQuery(oldest);
    return ms;
  }
}
