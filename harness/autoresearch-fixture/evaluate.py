import pathlib
import sys


def load_metric(train_path):
    namespace = {"__name__": "ff5_fixture_train"}
    source = train_path.read_text()
    exec(compile(source, str(train_path), "exec"), namespace)
    value = namespace["metric"]()
    if not isinstance(value, (int, float)):
        raise RuntimeError("metric() must return a number")
    return float(value)


if __name__ == "__main__":
    root = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else pathlib.Path(__file__).parent
    print(f"metric: {load_metric(root / 'train.py'):.4f}")
