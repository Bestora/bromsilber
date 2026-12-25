// The only bridge between libjxl and JavaScript: decodes one codestream (one DNG tile) into a Uint16Array on the
// JavaScript heap. JxlDecoder reads the header so that the caller can allocate that array, then fills it row by row,
// so that no second copy of the picture exists inside WebAssembly memory.
//
// Samples come out as stored: in the bit depth of the codestream, in its own colour space and transfer function
// (no colour management is linked in) and in stored orientation.
#include <emscripten/em_js.h>
#include <emscripten/emscripten.h>
#include <jxl/decode.h>

#include <cstddef>
#include <cstdint>

namespace {

// Copies `count` samples into the array the caller put into Module.out, starting at sample `at`.
EM_JS(void, copyRow, (const uint16_t* pixels, unsigned at, unsigned count), {
  Module['out'].set(HEAPU16.subarray(pixels >>> 1, (pixels >>> 1) + count), at);
});

// Error codes, spelled out in jxl.ts.
enum Status { OK = 0, BROKEN = 1, TRUNCATED = 2, MEMORY = 3, TOO_LARGE = 4, SAMPLE_TYPE = 5, NEEDS_CMS = 6 };

// Same limit as one chunk in dng/samples.ts, so that a corrupt header cannot ask for gigabytes.
constexpr uint64_t MAX_SAMPLES = 1 << 28;

JxlDecoder* decoder = nullptr;
uint32_t width = 0, channels = 0, bits = 0;

void release() {
  if (decoder) JxlDecoderDestroy(decoder);
  decoder = nullptr;
}

// The input is deliberately not closed (JxlDecoderCloseInput): only then does a cut off codestream ask for more
// instead of failing like a corrupt one.
Status failure(JxlDecoderStatus status) { return status == JXL_DEC_NEED_MORE_INPUT ? TRUNCATED : BROKEN; }

void writeRun(void*, size_t x, size_t y, size_t count, const void* pixels) {
  copyRow(static_cast<const uint16_t*>(pixels), static_cast<unsigned>((y * width + x) * channels),
          static_cast<unsigned>(count * channels));
}

Status readHeader(const uint8_t* data, size_t size, uint32_t* info) {
  decoder = JxlDecoderCreate(nullptr);
  if (!decoder) return MEMORY;
  // Spot colours would be painted into the colour channels, and orientation is the DNG's business.
  if (JxlDecoderSetKeepOrientation(decoder, JXL_TRUE) != JXL_DEC_SUCCESS ||
      JxlDecoderSetRenderSpotcolors(decoder, JXL_FALSE) != JXL_DEC_SUCCESS ||
      JxlDecoderSubscribeEvents(decoder, JXL_DEC_BASIC_INFO | JXL_DEC_COLOR_ENCODING | JXL_DEC_FULL_IMAGE) !=
          JXL_DEC_SUCCESS ||
      JxlDecoderSetInput(decoder, data, size) != JXL_DEC_SUCCESS)
    return BROKEN;

  JxlDecoderStatus status = JxlDecoderProcessInput(decoder);
  if (status != JXL_DEC_BASIC_INFO) return failure(status);
  JxlBasicInfo basic;
  if (JxlDecoderGetBasicInfo(decoder, &basic) != JXL_DEC_SUCCESS) return BROKEN;
  if (basic.exponent_bits_per_sample != 0 || basic.bits_per_sample > 16) return SAMPLE_TYPE;
  if (static_cast<uint64_t>(basic.xsize) * basic.ysize > MAX_SAMPLES / basic.num_color_channels) return TOO_LARGE;
  width = basic.xsize;
  channels = basic.num_color_channels;
  bits = basic.bits_per_sample;

  status = JxlDecoderProcessInput(decoder);
  if (status != JXL_DEC_COLOR_ENCODING) return failure(status);
  // An XYB picture has to be converted back into its own colour space. libjxl can do that for the spaces it can
  // describe itself; for one given only as an ICC profile it would silently hand out sRGB instead.
  JxlColorEncoding encoding;
  if (!basic.uses_original_profile &&
      JxlDecoderGetColorAsEncodedProfile(decoder, JXL_COLOR_PROFILE_TARGET_ORIGINAL, &encoding) != JXL_DEC_SUCCESS)
    return NEEDS_CMS;

  info[0] = basic.xsize;
  info[1] = basic.ysize;
  info[2] = channels;
  info[3] = bits;
  return OK;
}

Status readPixels() {
  if (!decoder) return BROKEN;
  JxlDecoderStatus status = JxlDecoderProcessInput(decoder);
  if (status != JXL_DEC_NEED_IMAGE_OUT_BUFFER) return failure(status);
  const JxlPixelFormat format = {channels, JXL_TYPE_UINT16, JXL_NATIVE_ENDIAN, 0};
  // 12 bit stays 0..4095 instead of being stretched to the full 16 bit.
  const JxlBitDepth depth = {JXL_BIT_DEPTH_FROM_CODESTREAM, 0, 0};
  if (JxlDecoderSetImageOutCallback(decoder, &format, writeRun, nullptr) != JXL_DEC_SUCCESS ||
      JxlDecoderSetImageOutBitDepth(decoder, &depth) != JXL_DEC_SUCCESS)
    return BROKEN;
  status = JxlDecoderProcessInput(decoder);
  // Only the first frame: a DNG tile is a still picture.
  return status == JXL_DEC_FULL_IMAGE ? OK : failure(status);
}

}  // namespace

extern "C" {

// Reads the header of `data`, which must stay valid until jxlDecode. Writes width, height, channels and bits to `info`.
EMSCRIPTEN_KEEPALIVE int jxlOpen(const uint8_t* data, size_t size, uint32_t* info) {
  release();
  const Status status = readHeader(data, size, info);
  if (status != OK) release();
  return status;
}

// Writes width · height · channels samples into Module.out and frees the decoder.
EMSCRIPTEN_KEEPALIVE int jxlDecode() {
  const Status status = readPixels();
  release();
  return status;
}

}  // extern "C"
