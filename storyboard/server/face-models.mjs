// Bobot model cek kemiripan wajah (docs/kontrak-kemiripan-wajah.md bagian 2). Dipakai mesin ukur dan skrip unduh.
// sha256 dari pointer git-lfs repo resmi OpenCV Zoo (dicek 29 Nov 2026); berkasnya tidak ikut git.
// Bobot InsightFace/ArcFace tidak boleh ditambahkan di sini: lisensinya non-komersial.
const ZOO = 'https://github.com/opencv/opencv_zoo/raw/main/models';

export const FACE_MODELS = {
  // YuNet, lisensi MIT. Versi 2026may berbobot sama persis dengan 2023mar (yang dipakai uji Python), hanya ukuran
  // masukannya dibuat bebas supaya bisa dijalankan ONNX Runtime di luar 640 x 640.
  detector: {
    file: 'face_detection_yunet_2026may.onnx',
    url: `${ZOO}/face_detection_yunet/face_detection_yunet_2026may.onnx`,
    sha256: 'ebafce4e3c118d6554634be5c27ab333b4c047a9a8c3faf1d7cf93101c22f0f0',
    bytes: 229738,
  },
  // SFace, lisensi Apache 2.0.
  recognizer: {
    file: 'face_recognition_sface_2021dec.onnx',
    url: `${ZOO}/face_recognition_sface/face_recognition_sface_2021dec.onnx`,
    sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
    bytes: 38696353,
  },
};

// Ikut disimpan di tiap hasil ukur, supaya hasil dari model lama dikenali bila model diganti.
export const FACE_MODEL_VERSION = 'yunet-2026may+sface-2021dec';
