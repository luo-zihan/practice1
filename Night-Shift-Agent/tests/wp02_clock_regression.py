"""Run the original synthetic-clock WP02 cases without changing their assertions."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).absolute().parent))
import test_wp02

original=test_wp02.ws.create


def synthetic_clock(*args,**kwargs):
    kwargs.setdefault("clock",lambda:test_wp02.NOW)
    return original(*args,**kwargs)


if __name__=="__main__":
    sys.argv[1:]=[]
    with patch.object(test_wp02.ws,"create",side_effect=synthetic_clock):
        unittest.main(module=test_wp02,verbosity=2)
