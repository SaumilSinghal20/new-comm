import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from ai_service.audio_extract import extract_audio
from ai_service.pipeline import transcribe


def make_video(directory):
    video = Path(directory) / 'lecture.mp4'
    subprocess.run(
        ['ffmpeg', '-nostdin', '-v', 'error', '-y',
         '-f', 'lavfi', '-i', 'testsrc=duration=20:size=640x480:rate=15',
         '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20',
         '-c:v', 'libx264', '-c:a', 'aac', '-shortest', str(video)],
        check=True, capture_output=True, timeout=120)
    return video


@unittest.skipUnless(shutil.which('ffmpeg'), 'ffmpeg unavailable')
class AudioExtractTests(unittest.TestCase):
    def test_video_becomes_small_speech_audio(self):
        with tempfile.TemporaryDirectory() as directory:
            video = make_video(directory)
            audio = extract_audio(str(video), directory)
            self.assertIsNotNone(audio)
            self.assertLess(audio.stat().st_size, video.stat().st_size)
            self.assertLess(audio.stat().st_size, 25_000_000)
            self.assertIn(audio.suffix, {'.ogg', '.m4a'})

    def test_small_audio_is_sent_as_is(self):
        with tempfile.TemporaryDirectory() as directory:
            clip = Path(directory) / 'clip.mp3'
            clip.write_bytes(b'fixture')
            self.assertIsNone(extract_audio(str(clip), directory))

    def test_groq_receives_extracted_audio_not_video(self):
        with tempfile.TemporaryDirectory() as directory:
            video = make_video(directory)
            seen = {}

            def fake_groq(path):
                seen['suffix'] = Path(path).suffix
                seen['size'] = Path(path).stat().st_size
                return {'transcript': 'hello', 'provider': 'groq'}

            with patch.dict(os.environ, {'AI_PROVIDER': 'groq'}), \
                    patch('ai_service.groq_audio.transcribe_groq', side_effect=fake_groq):
                result = transcribe(str(video))
            self.assertEqual(result['transcript'], 'hello')
            self.assertIn(seen['suffix'], {'.ogg', '.m4a'})
            self.assertLess(seen['size'], video.stat().st_size)


if __name__ == '__main__':
    unittest.main()
