const express = require('express');
const router = express.Router();
const upload = require('../middleware/uploadMiddleware');
const { protect, admin } = require('../middleware/authMiddleware');

const fs = require('node:fs/promises');
async function verifyImages(req, res, next) {
    const files = req.files || [req.file].filter(Boolean);
    for (const file of files) {
        const handle = await fs.open(file.path, 'r');
        const b = Buffer.alloc(12);
        try {
            await handle.read(b, 0, 12, 0);
        } finally {
            await handle.close();
        }
        const type = file.mimetype.split('/')[1];
        const valid = {
            jpeg: b.subarray(0, 3).toString('hex') === 'ffd8ff',
            png: b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
            gif: ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6)),
            webp: b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
        };
        if (!valid[type]) {
            await Promise.all(files.map((f) => fs.unlink(f.path)));
            return res.status(400).json({ message: 'Invalid image content' });
        }
    }
    // Optional existing Cloudinary adapter. Never fall back silently on provider failure.
    if (process.env.NODE_ENV !== 'test' && process.env.ADMIN_IMAGE_STORAGE === 'cloudinary') {
        try {
            const { cloudinary } = require('../config/cloudinary');
            for (const file of files) {
                const result = await cloudinary.uploader.upload(file.path, {
                    folder: 'royal-african-pharma/catalogue',
                    resource_type: 'image',
                });
                file.publicUrl = result.secure_url;
            }
        } catch {
            return res.status(503).json({ message: 'Cloud image storage unavailable' });
        } finally {
            await Promise.all(files.map((f) => fs.unlink(f.path)));
        }
    }
    next();
}
// @desc    Upload single image
// @route   POST /api/upload
// @access  Private/Admin
router.post('/', protect, admin, upload.single('image'), verifyImages, (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'No file uploaded' });
        }

        res.json({
            message: 'Image uploaded successfully',
            imageUrl: req.file.publicUrl || `/uploads/${req.file.filename}`,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

// @desc    Upload multiple images
// @route   POST /api/upload/multiple
// @access  Private/Admin
router.post('/multiple', protect, admin, upload.array('images', 5), verifyImages, (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ message: 'No files uploaded' });
        }

        const imageUrls = req.files.map((file) => file.publicUrl || `/uploads/${file.filename}`);

        res.json({
            message: `${req.files.length} images uploaded successfully`,
            imageUrls,
        });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;
