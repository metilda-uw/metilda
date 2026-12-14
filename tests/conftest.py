"""Shared test set-up: no test ever reaches the real Firebase project.

The server writes owner records, removes pitch art and lists recordings in Firebase with its
admin key (metilda.controllers.firebase_data). In every test those steps are replaced by a
recorder that remembers what was asked and can be told to fail; the low-level connections are
replaced by a guard that stops the test. A test file that checks firebase_data itself overrides
the `firebase_calls` fixture with its own fakes.
"""
import pytest

from metilda.controllers import firebase_data


class FirebaseCalls(object):
    """Records the Firebase steps the server took, in order, as (step, argument, ...)."""

    def __init__(self):
        self.calls = []
        self.failing = set()          # names of steps that should raise
        self.recordings = []          # what student_recordings answers

    def _step(self, name, *args):
        self.calls.append((name,) + args)
        if name in self.failing:
            raise RuntimeError('simulated Firebase failure in ' + name)

    def record_owner(self, luid, owner):
        self._step('record_owner', luid, owner)

    def forget_owner(self, luid):
        self._step('forget_owner', luid)

    def remove_pitch_art(self, luid):
        self._step('remove_pitch_art', luid)

    def student_recordings(self, student_email):
        self._step('student_recordings', student_email)
        return self.recordings


def _no_real_firebase():
    raise AssertionError('tests must never reach the real Firebase project')


@pytest.fixture(autouse=True)
def firebase_calls(monkeypatch):
    calls = FirebaseCalls()
    for name in ('record_owner', 'forget_owner', 'remove_pitch_art', 'student_recordings'):
        monkeypatch.setattr(firebase_data, name, getattr(calls, name))
    monkeypatch.setattr(firebase_data, '_firestore', _no_real_firebase)
    monkeypatch.setattr(firebase_data, '_bucket', _no_real_firebase)
    return calls
