// The only bridge between LibRaw and JavaScript: one call decodes a whole file into a plain object whose arrays
// live on the JavaScript heap, so nothing inside WebAssembly memory outlives the call.
#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <libraw/libraw.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <ctime>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

using emscripten::typed_memory_view;
using emscripten::val;

namespace {

void check(int code) {
  if (code != LIBRAW_SUCCESS) throw std::runtime_error(libraw_strerror(code));
}

// Fixed size fields from file metadata need not be terminated.
template <size_t N>
std::string text(const char (&chars)[N]) {
  return std::string(chars, strnlen(chars, N));
}

template <typename T>
val numbers(const T* values, int count) {
  val array = val::array();
  for (int i = 0; i < count; i++) array.call<void>("push", static_cast<double>(values[i]));
  return array;
}

// Upper left 3×3 of a LibRaw matrix, row by row.
template <size_t Columns>
val matrix3(const float (*m)[Columns]) {
  val array = val::array();
  for (int r = 0; r < 3; r++)
    for (int c = 0; c < 3; c++) array.call<void>("push", static_cast<double>(m[r][c]));
  return array;
}

// LibRaw keeps dcraw's flip codes, the rest of the world speaks EXIF.
int exifOrientation(int flip) {
  static const int table[8] = {1, 2, 4, 3, 5, 8, 6, 7};
  return table[flip & 7];
}

// 0 red, 1 green, 2 blue, -1 for filters outside that set (CMYG, RGBE).
int cfaColour(LibRaw& raw, int row, int col) {
  const char name = raw.imgdata.idata.cdesc[raw.COLOR(row, col) & 3];
  return name == 'R' ? 0 : name == 'G' ? 1 : name == 'B' ? 2 : -1;
}

// True when the untouched mosaic can be described by four colours: that excludes X-Trans, Foveon, linear files,
// rotated Fuji Super CCD and patterns with a longer period.
bool isBayer(LibRaw& raw) {
  const auto& id = raw.imgdata.idata;
  if (id.filters <= 1000 || id.colors != 3 || !raw.imgdata.rawdata.raw_image) return false;
  if (raw.imgdata.rawdata.ioparams.fuji_width) return false;
  for (int r = 0; r < 8; r++)
    for (int c = 0; c < 4; c++)
      if (cfaColour(raw, r, c) < 0 || cfaColour(raw, r, c) != cfaColour(raw, r % 2, c % 2)) return false;
  return true;
}

// Mean of the cells of a repeating black pattern that fall on one 2×2 position.
template <typename T>
double patternBlack(const T* cblack, unsigned rows, unsigned cols, int row, int col) {
  if (!rows || !cols || rows * cols > LIBRAW_CBLACK_SIZE - 6) return 0;
  double sum = 0;
  for (unsigned i = 0; i < rows; i++)
    for (unsigned j = 0; j < cols; j++) sum += cblack[6 + (row + 2 * i) % rows * cols + (col + 2 * j) % cols];
  return sum / (rows * cols);
}

// Global + per channel + pattern. DNG files may give fractions, which LibRaw keeps aside and rounds off.
double blackAt(LibRaw& raw, int row, int col) {
  const auto& colour = raw.imgdata.color;
  const int channel = raw.COLOR(row, col) & 3;
  const double whole = static_cast<double>(colour.black) + colour.cblack[channel] +
                       patternBlack(colour.cblack, colour.cblack[4], colour.cblack[5], row, col);
  if (!raw.imgdata.idata.dng_version) return whole;
  const auto& levels = colour.dng_levels;
  const double exact = static_cast<double>(levels.dng_fblack) + levels.dng_fcblack[channel] +
                       patternBlack(levels.dng_fcblack, levels.dng_cblack[4], levels.dng_cblack[5], row, col);
  return std::fabs(exact - whole) < 1 ? exact : whole;
}

val newUint16Array(size_t length) { return val::global("Uint16Array").new_(static_cast<unsigned>(length)); }

val copyBytes(const void* bytes, size_t length) {
  return val(typed_memory_view(length, static_cast<const uint8_t*>(bytes))).call<val>("slice");
}

void addBayer(LibRaw& raw, val& out) {
  const auto& s = raw.imgdata.sizes;
  const size_t stride = s.raw_pitch ? s.raw_pitch / 2 : s.raw_width;
  // Clamped like LibRaw's own copy, so inconsistent file headers cannot make us read past the buffer.
  const int width = std::min<int>(s.width, static_cast<int>(stride) - s.left_margin);
  const int height = std::min<int>(s.height, s.raw_height - s.top_margin);
  if (width <= 0 || height <= 0) throw std::runtime_error("visible area lies outside the sensor data");

  val data = newUint16Array(size_t(width) * height);
  const uint16_t* first = raw.imgdata.rawdata.raw_image + size_t(s.top_margin) * stride + s.left_margin;
  for (int row = 0; row < height; row++)
    data.call<void>("set", val(typed_memory_view(width, first + size_t(row) * stride)),
                    static_cast<unsigned>(row) * width);

  int cfa[4];
  double black[4], white[4];
  for (int i = 0; i < 4; i++) {
    cfa[i] = cfaColour(raw, i / 2, i % 2);
    black[i] = blackAt(raw, i / 2, i % 2);
    white[i] = raw.imgdata.color.maximum;
  }
  out.set("layout", val("bayer"));
  out.set("width", width);
  out.set("height", height);
  out.set("data", data);
  out.set("cfa", numbers(cfa, 4));
  out.set("black", numbers(black, 4));
  out.set("white", numbers(white, 4));
}

// Everything that is not a plain Bayer mosaic goes through LibRaw's pipeline, reduced to black subtraction,
// scaling to full 16 bit and demosaicing: no white balance, matrix, gamma, rotation or brightening.
void addRgb(LibRaw& raw, val& out) {
  const int colours = raw.imgdata.idata.colors;
  if (colours != 3 && colours != 1) throw std::runtime_error("sensors with four filter colours are not supported");

  auto& p = raw.imgdata.params;
  p.output_color = 0;
  p.user_flip = 0;
  p.highlight = 0;
  p.no_auto_bright = 1;
  // Otherwise the white level would follow the brightest pixel of each picture.
  p.adjust_maximum_thr = 0;
  for (float& m : p.user_mul) m = 1;
  // X-Trans in one Markesteijn pass (also darktable's default): three passes take about twice as long in one thread.
  if (raw.imgdata.idata.filters == LIBRAW_XTRANS) p.user_qual = 2;
  check(raw.dcraw_process());

  const unsigned width = raw.imgdata.sizes.iwidth, height = raw.imgdata.sizes.iheight;
  const size_t pixels = size_t(width) * height;
  // Packed in place from four to three channels, so no second full size buffer is needed.
  auto* image = raw.imgdata.image;
  uint16_t* packed = &image[0][0];
  for (size_t i = 0; i < pixels; i++) {
    const uint16_t r = image[i][0];
    const uint16_t g = colours == 1 ? r : image[i][1];
    const uint16_t b = colours == 1 ? r : image[i][2];
    packed[3 * i] = r;
    packed[3 * i + 1] = g;
    packed[3 * i + 2] = b;
  }
  val data = newUint16Array(pixels * 3);
  data.call<void>("set", val(typed_memory_view(pixels * 3, packed)));

  const int black[4] = {0, 0, 0, 0};
  const int white[4] = {65535, 65535, 65535, 65535};
  out.set("layout", val("rgb"));
  out.set("width", width);
  out.set("height", height);
  out.set("data", data);
  out.set("black", numbers(black, 4));
  out.set("white", numbers(white, 4));
}

// LibRaw copies DNG values into its colour data but not the flags saying which were present, so test the values.
template <typename T>
bool anyNonZero(const T* values, int count) {
  return std::any_of(values, values + count, [](T v) { return v != 0; });
}

void addDng(LibRaw& raw, val& out) {
  const unsigned version = raw.imgdata.idata.dng_version;
  if (!version) return;
  const auto& colour = raw.imgdata.color;
  val dng = val::object();
  dng.set("version", std::to_string(version >> 24) + "." + std::to_string(version >> 16 & 255) + "." +
                         std::to_string(version >> 8 & 255) + "." + std::to_string(version & 255));
  val calibrations = val::array();
  for (const auto& source : colour.dng_color) {
    const bool hasColour = anyNonZero(&source.colormatrix[0][0], 9);
    const bool hasForward = anyNonZero(&source.forwardmatrix[0][0], 12);
    if (!hasColour && !hasForward) continue;
    val entry = val::object();
    entry.set("illuminant", static_cast<int>(source.illuminant));
    if (hasColour) entry.set("colorMatrix", matrix3(source.colormatrix));
    if (hasForward) entry.set("forwardMatrix", matrix3(source.forwardmatrix));
    if (anyNonZero(&source.calibration[0][0], 16)) entry.set("cameraCalibration", matrix3(source.calibration));
    calibrations.call<void>("push", entry);
  }
  dng.set("calibrations", calibrations);
  const auto& levels = colour.dng_levels;
  if (levels.analogbalance[0] > 0) dng.set("analogBalance", numbers(levels.analogbalance, 3));
  if (levels.asshotneutral[0] > 0) dng.set("asShotNeutral", numbers(levels.asshotneutral, 3));
  // -999 is LibRaw's marker for "not in the file".
  if (levels.baseline_exposure > -999) dng.set("baselineExposure", static_cast<double>(levels.baseline_exposure));
  out.set("dng", dng);
}

void addColour(LibRaw& raw, val& out) {
  const auto& colour = raw.imgdata.color;
  // Zero red or blue means the camera recorded no multipliers LibRaw understands.
  if (colour.cam_mul[0] > 0 && colour.cam_mul[2] > 0) out.set("cameraMul", numbers(colour.cam_mul, 4));
  if (anyNonZero(&colour.cam_xyz[0][0], 9)) out.set("camXyz", matrix3(colour.cam_xyz));
  out.set("whiteBalanceApplied", colour.as_shot_wb_applied != 0);
  addDng(raw, out);
}

void addCrop(LibRaw& raw, val& out) {
  const auto& s = raw.imgdata.sizes;
  // Rotating a Fuji Super CCD or stretching non square pixels would move the rectangle.
  if (raw.imgdata.rawdata.ioparams.fuji_width || s.pixel_aspect != 1) return;
  const auto& inset = s.raw_inset_crops[0];
  if (inset.cleft == 0xffff || inset.ctop == 0xffff || !inset.cwidth || !inset.cheight) return;
  const int left = inset.cleft - s.left_margin, top = inset.ctop - s.top_margin;
  if (left < 0 || top < 0 || left + inset.cwidth > s.width || top + inset.cheight > s.height) return;
  if (inset.cwidth == s.width && inset.cheight == s.height) return;
  val crop = val::object();
  crop.set("left", left);
  crop.set("top", top);
  crop.set("width", static_cast<int>(inset.cwidth));
  crop.set("height", static_cast<int>(inset.cheight));
  out.set("crop", crop);
}

void addExif(LibRaw& raw, val& out) {
  const auto& id = raw.imgdata.idata;
  const auto& other = raw.imgdata.other;
  val exif = val::object();
  exif.set("make", text(id.make));
  exif.set("model", text(id.model));
  std::string lens = text(raw.imgdata.lens.Lens);
  if (lens.empty()) lens = text(raw.imgdata.lens.makernotes.Lens);
  if (!lens.empty()) exif.set("lens", lens);
  if (other.iso_speed > 0) exif.set("iso", static_cast<double>(other.iso_speed));
  if (other.shutter > 0) exif.set("shutterS", static_cast<double>(other.shutter));
  if (other.aperture > 0) exif.set("aperture", static_cast<double>(other.aperture));
  if (other.focal_len > 0) exif.set("focalLengthMm", static_cast<double>(other.focal_len));
  if (other.timestamp > 0) {
    // LibRaw read the camera's wall clock as local time; converting back the same way restores it.
    std::tm clock{};
    char iso[32];
    if (localtime_r(&other.timestamp, &clock) && std::strftime(iso, sizeof iso, "%Y-%m-%dT%H:%M:%S", &clock))
      exif.set("takenAt", std::string(iso));
  }
  out.set("exif", exif);
  out.set("orientation", exifOrientation(raw.imgdata.sizes.flip));
}

// Cameras embed several previews; take the largest JPEG.
void addPreview(LibRaw& raw, val& out) {
  const auto& list = raw.imgdata.thumbs_list;
  std::vector<int> order;
  for (int i = 0; i < list.thumbcount && i < LIBRAW_THUMBNAIL_MAXCOUNT; i++) order.push_back(i);
  std::stable_sort(order.begin(), order.end(),
                   [&](int a, int b) { return list.thumblist[a].tlength > list.thumblist[b].tlength; });
  for (int index : order) {
    if (raw.unpack_thumb_ex(index) != LIBRAW_SUCCESS) continue;
    const auto& thumb = raw.imgdata.thumbnail;
    const auto* bytes = reinterpret_cast<const uint8_t*>(thumb.thumb);
    if (thumb.tformat != LIBRAW_THUMBNAIL_JPEG || !bytes || thumb.tlength < 4) continue;
    if (bytes[0] != 0xff || bytes[1] != 0xd8) continue;
    out.set("preview", copyBytes(bytes, thumb.tlength));
    return;
  }
}

val decodeFile(uintptr_t address, size_t length) {
  val out = val::object();
  try {
    // Several hundred kilobytes, too large for the stack. Destroying it releases every buffer LibRaw allocated.
    const auto raw = std::make_unique<LibRaw>(LIBRAW_OPTIONS_NO_DATAERR_CALLBACK);
    check(raw->open_buffer(reinterpret_cast<const void*>(address), length));
    check(raw->unpack());
    // LibRaw returns a black frame without complaint if a cut off file ends before its sensor data begins.
    const auto& stored = raw->get_internal_data_pointer()->unpacker_data;
    if (static_cast<uint64_t>(stored.data_offset) >= length) throw std::runtime_error("the file is truncated");
    // Metadata first: processing the RGB path rewrites levels and geometry.
    addColour(*raw, out);
    addExif(*raw, out);
    addCrop(*raw, out);
    if (isBayer(*raw)) {
      addBayer(*raw, out);
    } else {
      addRgb(*raw, out);
    }
    out.set("dataWarning", raw->error_count() > 0);
    addPreview(*raw, out);
  } catch (const std::bad_alloc&) {
    out = val::object();
    out.set("error", val("not enough memory"));
  } catch (const std::exception& e) {
    out = val::object();
    out.set("error", std::string(e.what()));
  }
  return out;
}

}  // namespace

EMSCRIPTEN_BINDINGS(bromsilber_libraw) { emscripten::function("decode", &decodeFile); }
