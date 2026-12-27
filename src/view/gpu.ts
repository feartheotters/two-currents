/** The graphics chip's name, as far as the browser gives it away. */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const extension = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(extension ? extension.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}
